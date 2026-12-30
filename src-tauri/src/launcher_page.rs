//! Switches the account in Plarium Play from outside (docs/several-games.md,
//! "Switching the account in Plarium Play"). The launcher shows neither its
//! side bar nor its accounts to Windows' accessibility interface, so this
//! looks at its picture: an account is known by its profile picture, and only
//! one it was told is clicked. The clicks are posted; the mouse stays free.
//!
//! Everything here blocks; call it off the async runtime.

use std::ffi::c_void;
use std::thread::sleep;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use windows::core::w;
use windows::Win32::Foundation::{HWND, LPARAM, POINT, RECT, WPARAM};
use windows::Win32::Graphics::Gdi::{
    CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits,
    ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
};
use windows::Win32::Storage::Xps::{PrintWindow, PRINT_WINDOW_FLAGS};
use windows::Win32::UI::HiDpi::GetDpiForWindow;
use windows::Win32::UI::WindowsAndMessaging::{
    FindWindowExW, GetClientRect, IsIconic, PostMessageW, ShowWindow, SW_RESTORE, WM_LBUTTONDOWN,
    WM_LBUTTONUP, WM_MOUSEMOVE,
};

/// The frame as the desktop composes it (`PW_RENDERFULLCONTENT`).
const RENDERED: PRINT_WINDOW_FLAGS = PRINT_WINDOW_FLAGS(2);
/// `MK_LBUTTON`.
const LEFT_BUTTON: usize = 1;

/// A round place on the page: its middle from the left edge and from the
/// BOTTOM edge, at 100 % scale in a wide window ([`page_scale`]). The account corner keeps its distance to the
/// bottom.
#[derive(Clone, Copy)]
struct Round {
    x: f64,
    bottom: f64,
    radius: f64,
}

/// The picture of the account that is signed in; a click on it opens the
/// account menu.
const SIGNED_IN: Round = Round { x: 48.0, bottom: 47.4, radius: 17.7 };
/// The green dot on it. Another page, or the open menu, does not show it.
const DOT: (f64, f64) = (60.0, 35.0);
const DOT_BGR: [u8; 3] = [89, 199, 52];
const DOT_TOLERANCE: u8 = 24;
/// The other accounts in the open menu: the first one, and the step to the
/// next.
const IN_MENU: Round = Round { x: 55.0, bottom: 109.0, radius: 20.0 };
const MENU_STEP: f64 = 50.0;
/// The pictures that fit beside each other.
const MENU_PLACES: usize = 8;

/// A picture is compared as `GRID` × `GRID` mean colours of the part that the
/// round edge and the dot leave free: from the middle, in radii.
const GRID: usize = 8;
const PART_X: (f64, f64) = (-0.6, 0.6);
const PART_Y: (f64, f64) = (-0.7, 0.3);
/// The mean difference of a colour value (0 to 255). One picture in both
/// places measured 4, a few pixels off 16; two pictures 44 and more.
const SAME: u32 = 22;

const MENU_TRIES: usize = 3;
const MENU_LOOKS: usize = 6;
const LOOK_EVERY: Duration = Duration::from_millis(300);
const SWITCH_TIMEOUT: Duration = Duration::from_secs(12);
const READY_TIMEOUT: Duration = Duration::from_secs(45);

/// An account's profile picture, small enough to compare.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Picture(Vec<u8>);

impl Picture {
    /// Whether both show the same picture, whatever size it was drawn at.
    pub fn same(&self, other: &Self) -> bool {
        self.0.len() == other.0.len() && !self.0.is_empty() && self.difference(other) <= SAME
    }

    fn difference(&self, other: &Self) -> u32 {
        let sum: u32 = self.0.iter().zip(&other.0).map(|(a, b)| u32::from(a.abs_diff(*b))).sum();
        sum / self.0.len().max(1) as u32
    }
}

/// The one place in the menu that shows `wanted`; `None` when no place or
/// more than one does.
fn only_match(menu: &[Picture], wanted: &Picture) -> Option<usize> {
    let mut found = menu.iter().enumerate().filter(|(_, p)| p.same(wanted));
    let (place, _) = found.next()?;
    found.next().is_none().then_some(place)
}

/// The launcher draws its whole page smaller in a narrow window, in steps:
/// from this width on (at 100 % scale), this size. Its own window is of the
/// smallest step as it first opens. The steps were seen between 1259 and 1299,
/// and between 1419 and 1459.
const SIZES: [(f64, f64); 2] = [(1440.0, 1.0), (1280.0, 0.9)];
const SMALLEST: f64 = 0.8;

/// Pixels per unit of the places above, in a page `width` pixels wide.
fn page_scale(width: i32, dpi: u32) -> f64 {
    let screen = f64::from(dpi) / 96.0;
    let wide = |from: f64| f64::from(width) >= from * screen;
    screen * SIZES.iter().find(|(from, _)| wide(*from)).map_or(SMALLEST, |(_, size)| *size)
}

/// The page as it looked at one moment.
struct Shot {
    /// 4 bytes a pixel (BGRA), top row first.
    pixels: Vec<u8>,
    width: i32,
    height: i32,
    scale: f64,
}

impl Shot {
    fn bgr(&self, x: i32, y: i32) -> Option<[u8; 3]> {
        if x < 0 || y < 0 || x >= self.width || y >= self.height {
            return None;
        }
        let i = ((y * self.width + x) * 4) as usize;
        self.pixels.get(i..i + 3)?.try_into().ok()
    }

    fn picture(&self, at: Round) -> Option<Picture> {
        let (x, y) = (at.x * self.scale, f64::from(self.height) - at.bottom * self.scale);
        let radius = at.radius * self.scale;
        let edge = |middle: f64, part: (f64, f64), i: usize| {
            (middle + radius * (part.0 + (part.1 - part.0) * i as f64 / GRID as f64)) as i32
        };
        let mut out = Vec::with_capacity(GRID * GRID * 3);
        for row in 0..GRID {
            for column in 0..GRID {
                let (x0, x1) = (edge(x, PART_X, column), edge(x, PART_X, column + 1));
                let (y0, y1) = (edge(y, PART_Y, row), edge(y, PART_Y, row + 1));
                let (mut sum, mut count) = ([0u32; 3], 0);
                for py in y0..y1.max(y0 + 1) {
                    for px in x0..x1.max(x0 + 1) {
                        let pixel = self.bgr(px, py)?;
                        for (s, c) in sum.iter_mut().zip(pixel) {
                            *s += u32::from(c);
                        }
                        count += 1;
                    }
                }
                out.extend(sum.map(|s| (s / count) as u8));
            }
        }
        Some(Picture(out))
    }

    /// The account that is signed in, `None` while its corner is not in sight.
    fn signed_in(&self) -> Option<Picture> {
        let x = (DOT.0 * self.scale) as i32;
        let y = self.height - (DOT.1 * self.scale) as i32;
        let dot = self.bgr(x, y)?;
        let green = dot.iter().zip(DOT_BGR).all(|(c, want)| c.abs_diff(want) <= DOT_TOLERANCE);
        green.then(|| self.picture(SIGNED_IN))?
    }

    fn menu(&self) -> Vec<Picture> {
        (0..MENU_PLACES).map_while(|i| self.picture(menu_place(i))).collect()
    }
}

fn menu_place(i: usize) -> Round {
    Round { x: IN_MENU.x + MENU_STEP * i as f64, ..IN_MENU }
}

/// The page inside the launcher's window.
pub struct Page {
    page: HWND,
    width: i32,
    height: i32,
    scale: f64,
}

impl Page {
    /// The launcher's page, `None` while no window of it is in sight.
    pub fn find() -> Option<Self> {
        let window = injector::find_processes(autopilot::launcher::LAUNCHER_EXE)
            .into_iter()
            .find_map(injector::visible_window)?;
        let window = HWND(window as *mut c_void);
        // SAFETY: plain window queries; a stale handle makes them fail.
        unsafe {
            if IsIconic(window).as_bool() {
                let _ = ShowWindow(window, SW_RESTORE);
            }
            let page =
                FindWindowExW(Some(window), None, w!("Chrome_RenderWidgetHostHWND"), None).ok()?;
            let mut size = RECT::default();
            GetClientRect(page, &mut size).ok()?;
            let scale = page_scale(size.right, GetDpiForWindow(page));
            let shown = size.right > 0 && size.bottom > 0 && scale > 0.0;
            shown.then_some(Self { page, width: size.right, height: size.bottom, scale })
        }
    }

    /// Waits until a freshly opened launcher shows who is signed in.
    pub fn ready() -> Option<Self> {
        let start = Instant::now();
        let mut last: Option<Picture> = None;
        while start.elapsed() < READY_TIMEOUT {
            if let Some(page) = Self::find() {
                let now = page.signed_in();
                if let (Some(now), Some(last)) = (&now, &last) {
                    if now.same(last) {
                        return Some(page);
                    }
                }
                last = now;
            }
            sleep(LOOK_EVERY);
        }
        None
    }

    /// The account that is signed in; `None` on another page or with the
    /// account menu open.
    pub fn signed_in(&self) -> Option<Picture> {
        self.shot()?.signed_in()
    }

    /// Switches to the account with the picture `wanted`. False: the user has
    /// to pick it.
    pub fn switch_to(&self, wanted: &Picture) -> bool {
        match self.signed_in() {
            Some(now) if now.same(wanted) => return true,
            Some(_) => {}
            None => {
                log::info!("Plarium Play does not show who is signed in");
                return false;
            }
        }
        let Some(place) = self.find_in_menu(wanted) else {
            log::info!("Plarium Play's menu does not show the account, or shows it twice");
            return false;
        };
        self.click(menu_place(place));
        let start = Instant::now();
        while start.elapsed() < SWITCH_TIMEOUT {
            sleep(LOOK_EVERY);
            if self.signed_in().is_some_and(|now| now.same(wanted)) {
                return true;
            }
        }
        log::info!("Plarium Play did not switch the account");
        false
    }

    /// Opens the account menu and finds `wanted` there: twice in the same
    /// place, for the menu may still move.
    fn find_in_menu(&self, wanted: &Picture) -> Option<usize> {
        for _ in 0..MENU_TRIES {
            self.click(SIGNED_IN);
            let mut last = None;
            for _ in 0..MENU_LOOKS {
                sleep(LOOK_EVERY);
                let shot = self.shot()?;
                // The corner still shows: the menu is not open.
                let open = shot.signed_in().is_none();
                let place = open.then(|| only_match(&shot.menu(), wanted)).flatten();
                if place.is_some() && place == last {
                    return place;
                }
                last = place;
            }
            // Open without the account: another click would close it.
            self.signed_in()?;
        }
        None
    }

    /// Posted to the page, so the mouse stays where it is.
    fn click(&self, at: Round) {
        let at = POINT {
            x: (at.x * self.scale) as i32,
            y: self.height - (at.bottom * self.scale) as i32,
        };
        let place = LPARAM(((at.y as isize) << 16) | at.x as isize);
        let post = |message, buttons| {
            // SAFETY: a message with plain numbers; a stale handle makes it fail.
            let _ = unsafe { PostMessageW(Some(self.page), message, WPARAM(buttons), place) };
            sleep(Duration::from_millis(80));
        };
        post(WM_MOUSEMOVE, 0);
        post(WM_LBUTTONDOWN, LEFT_BUTTON);
        post(WM_LBUTTONUP, 0);
    }

    fn shot(&self) -> Option<Shot> {
        let (w, h) = (self.width, self.height);
        let mut out = vec![0u8; (w * h * 4) as usize];
        // SAFETY: every handle made here is released here, and `out` holds
        // exactly the `w` × `h` pixels the header asks for.
        let lines = unsafe {
            let screen = GetDC(Some(self.page));
            let memory = CreateCompatibleDC(Some(screen));
            let bitmap = CreateCompatibleBitmap(screen, w, h);
            let old = SelectObject(memory, bitmap.into());
            let printed = PrintWindow(self.page, memory, RENDERED).as_bool();
            let mut info = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: w,
                    biHeight: -h,
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };
            let bits = Some(out.as_mut_ptr().cast());
            let lines = if printed {
                GetDIBits(memory, bitmap, 0, h as u32, bits, &mut info, DIB_RGB_COLORS)
            } else {
                0
            };
            SelectObject(memory, old);
            let _ = DeleteObject(bitmap.into());
            let _ = DeleteDC(memory);
            ReleaseDC(Some(self.page), screen);
            lines
        };
        (lines == h).then_some(Shot { pixels: out, width: w, height: h, scale: self.scale })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A page with one round picture, its colours made from `seed`.
    fn page(at: Round, scale: f64, seed: f64) -> Shot {
        let (width, height) = ((500.0 * scale) as i32, (200.0 * scale) as i32);
        let mut pixels = vec![240u8; (width * height * 4) as usize];
        let (cx, cy) = (at.x * scale, f64::from(height) - at.bottom * scale);
        for y in 0..height {
            for x in 0..width {
                let u = (f64::from(x) - cx) / (at.radius * scale);
                let v = (f64::from(y) - cy) / (at.radius * scale);
                if u * u + v * v < 1.0 {
                    let i = ((y * width + x) * 4) as usize;
                    for c in 0..3 {
                        let wave = ((u * 2.0 + v * 3.0 + c as f64) * seed).sin();
                        pixels[i + c] = (127.0 + 120.0 * wave) as u8;
                    }
                }
            }
        }
        Shot { pixels, width, height, scale }
    }

    #[test]
    fn a_picture_is_known_in_both_places_and_at_any_scale() {
        let corner = page(SIGNED_IN, 1.0, 1.3).picture(SIGNED_IN).unwrap();
        let menu = page(menu_place(2), 1.75, 1.3).menu();
        assert_eq!(menu.len(), MENU_PLACES);
        assert_eq!(only_match(&menu, &corner), Some(2));
        let other = page(SIGNED_IN, 1.75, 2.9).picture(SIGNED_IN).unwrap();
        assert_eq!(only_match(&menu, &other), None);
    }

    /// Measured on the launcher, its green dot 60 units from the left.
    #[test]
    fn a_narrow_window_draws_the_page_smaller() {
        for (width, dpi, size) in [
            (1868, 168, 0.8),
            (2203, 168, 0.8),
            (2273, 168, 0.9),
            (2483, 168, 0.9),
            (2553, 168, 1.0),
            (3841, 168, 1.0),
            (2446, 192, 0.8),
            (2598, 192, 0.9),
            (2958, 192, 1.0),
        ] {
            let want = f64::from(dpi) / 96.0 * size;
            assert!((page_scale(width, dpi) - want).abs() < 1e-9, "{width} px at {dpi} dpi");
        }
        assert_eq!(page_scale(1000, 0), 0.0);
    }

    /// Against the real Plarium Play: open it on its first page, then
    /// `cargo test -p ruestmeister --lib live_launcher -- --ignored --nocapture`.
    /// Opens the account menu and leaves it open; switches nothing.
    #[test]
    #[ignore = "needs Plarium Play open with a second account"]
    fn live_launcher_shows_its_accounts() {
        use windows::Win32::UI::HiDpi::{
            SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
        };
        // As the app runs; Windows gives a plain test program scaled-down sizes.
        // SAFETY: a setting of this thread only.
        unsafe { SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
        let page = Page::find().expect("no window of Plarium Play in sight");
        println!("{} x {}, scale {}", page.width, page.height, page.scale);
        page.signed_in().expect("the signed-in account is not where it should be");
        page.click(SIGNED_IN);
        sleep(Duration::from_secs(2));
        let menu = page.shot().unwrap().menu();
        // The picture in the first place is still there in a second look.
        let place = page.shot().unwrap();
        assert!(place.signed_in().is_none(), "the menu did not open");
        assert_eq!(only_match(&place.menu(), &menu[0]), Some(0));
    }

    #[test]
    fn two_accounts_with_one_picture_are_left_to_the_user() {
        let a = page(SIGNED_IN, 1.0, 1.3).picture(SIGNED_IN).unwrap();
        assert_eq!(only_match(&[a.clone(), a.clone()], &a), None);
    }

    #[test]
    fn only_a_corner_with_its_dot_counts() {
        let mut shot = page(SIGNED_IN, 1.0, 1.3);
        assert_eq!(shot.signed_in(), None);
        let i = ((shot.height - DOT.1 as i32) * shot.width + DOT.0 as i32) as usize * 4;
        shot.pixels[i..i + 3].copy_from_slice(&DOT_BGR);
        assert!(shot.signed_in().is_some());
    }
}
