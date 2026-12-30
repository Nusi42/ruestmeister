//! A window's picture, taken from outside: the agent's screenshot of the game,
//! and the look at Plarium Play's page.

use windows::Win32::Foundation::HWND;
use windows::Win32::Graphics::Gdi::{
    BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits,
    ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, SRCCOPY,
};
use windows::Win32::Storage::Xps::{PrintWindow, PRINT_WINDOW_FLAGS};

/// `PW_RENDERFULLCONTENT` — asks DWM for the composed frame, which is what
/// a hardware-rendered window actually shows.
const PW_RENDERFULLCONTENT: PRINT_WINDOW_FLAGS = PRINT_WINDOW_FLAGS(2);

/// The `w` × `h` pixels of `window`'s inside, 4 bytes each (BGRA), top row
/// first. `or_screen`: a window that prints blank is copied off the screen
/// where it stands, so it has to be in front.
pub fn pixels(window: HWND, w: i32, h: i32, or_screen: bool) -> Option<Vec<u8>> {
    if w <= 0 || h <= 0 {
        return None;
    }
    let mut out = vec![0u8; w as usize * h as usize * 4];
    // SAFETY: every handle made here is released here, and `out` holds
    // exactly the `w` × `h` pixels the header asks for.
    let lines = unsafe {
        let screen = GetDC(Some(window));
        let memory = CreateCompatibleDC(Some(screen));
        let bitmap = CreateCompatibleBitmap(screen, w, h);
        let old = SelectObject(memory, bitmap.into());
        let read = |buf: &mut [u8]| {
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
            let bits = Some(buf.as_mut_ptr().cast());
            GetDIBits(memory, bitmap, 0, h as u32, bits, &mut info, DIB_RGB_COLORS)
        };
        let printed = PrintWindow(window, memory, PW_RENDERFULLCONTENT).as_bool();
        let mut lines = if printed { read(&mut out) } else { 0 };
        // A blank print (all one colour) is the swap-chain case: copy the
        // screen where the window stands instead. `||` short-circuits, so a
        // print that already failed never pays for the full-buffer scan.
        if or_screen && (lines == 0 || blank(&out)) {
            let _ = BitBlt(memory, 0, 0, w, h, Some(screen), 0, 0, SRCCOPY);
            lines = read(&mut out);
        }
        SelectObject(memory, old);
        let _ = DeleteObject(bitmap.into());
        let _ = DeleteDC(memory);
        ReleaseDC(Some(window), screen);
        lines
    };
    (lines == h).then_some(out)
}

/// Whether every pixel has the same colour.
fn blank(pixels: &[u8]) -> bool {
    pixels.as_chunks::<4>().0.iter().all(|px| px[..3] == pixels[..3])
}

#[cfg(test)]
mod tests {
    use super::blank;

    #[test]
    fn only_one_colour_is_blank_whatever_its_alpha() {
        assert!(blank(&[1, 2, 3, 0, 1, 2, 3, 255]));
        assert!(!blank(&[1, 2, 3, 0, 1, 2, 4, 0]));
    }
}
