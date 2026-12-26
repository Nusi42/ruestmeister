//! Reading a number the game SHOWS. A label is localized — "1,000" in
//! English, "1.000" in German, "1 000" in French — so its text is parsed
//! here and nowhere else. What the app stores or sends is the plain number;
//! a localized spelling never leaves this module.

/// A whole count as the game prints it: digit groups of three joined by
/// any one grouping mark. `None` for anything else — "1.2K", "1,5", "" —
/// rather than a wrong number: an abbreviation read digit by digit is off
/// by a factor of a thousand.
pub fn count(text: &str) -> Option<u64> {
    const MARKS: [char; 6] = [',', '.', '\'', ' ', '\u{a0}', '\u{202f}'];
    let text = text.trim();
    let groups: Vec<&str> = text.split(MARKS).collect();
    let all_digits = |g: &str| !g.is_empty() && g.bytes().all(|b| b.is_ascii_digit());
    let (first, rest) = groups.split_first()?;
    let grouped = rest.is_empty() || first.len() <= 3;
    if !grouped || !all_digits(first) || rest.iter().any(|g| g.len() != 3 || !all_digits(g)) {
        return None;
    }
    groups.concat().parse().ok()
}

#[cfg(test)]
mod tests {
    use super::count;

    #[test]
    fn reads_every_grouping_the_game_prints() {
        for text in ["1000", "1,000", "1.000", "1 000", "1\u{a0}000", "1\u{202f}000", "1'000"] {
            assert_eq!(count(text), Some(1000), "{text:?}");
        }
        assert_eq!(count(" 8,092 "), Some(8092));
        assert_eq!(count("12.345.678"), Some(12_345_678));
        assert_eq!(count("7"), Some(7));
    }

    #[test]
    fn refuses_what_is_not_a_whole_count() {
        for text in ["", "1.2K", "1,5", "1000,000", "1,00", "12,34,567", "x3", "-5"] {
            assert_eq!(count(text), None, "{text:?}");
        }
    }
}
