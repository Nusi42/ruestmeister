//! The game's skill-formula expression language.
//!
//! Grammar as observed across the live static data (captured, see
//! docs/reference/data/damage-formula.md; re-verified by parsing the whole
//! distilled corpus in this crate's tests):
//!
//! ```text
//! or    := and ( "||" and )*
//! and   := cmp ( "&&" cmp )*
//! cmp   := add ( ("=="|"!="|">="|"<="|">"|"<") add )?
//! add   := mul ( ("+"|"-") mul )*
//! mul   := pow ( ("*"|"/"|"%") pow )*
//! pow   := unary ( "^" pow )?                      # right-assoc, e.g. 0.5^hits
//! unary := "-" unary | "!" unary | atom
//! atom  := number ident-tail? | ident ( "(" args? ")" )? | "(" or ")"
//! ```
//!
//! Everything evaluates to `f64`; booleans are `1.0` / `0.0` (the game itself
//! uses boolean sub-expressions as multiplicative gates, e.g.
//! `(targetIsBoss||targetIsMinion)*0.03*TRG_HP`). `FLOOR(x)` is a built-in.
//! Quirks the live data forces (full-corpus dump):
//! - implicit multiplication of a number directly followed by an identifier
//!   (`0.1TRG_B_HP` in skill 103's condition);
//! - a couple of records (mastery 500341, skill 66702) carry unbalanced `)` —
//!   [`Expr::parse_lenient`] recovers by prepending the missing `(`s, which
//!   restores the evidently intended grouping.

use std::collections::BTreeSet;
use std::fmt;

#[derive(Debug, Clone, PartialEq)]
pub enum Expr {
    Num(f64),
    Var(String),
    /// `ident(args…)` — game-side helper like `OwnerHasEffectOfKind(Freeze_KindId)`.
    Call(String, Vec<Expr>),
    Neg(Box<Expr>),
    Not(Box<Expr>),
    Bin(BinOp, Box<Expr>, Box<Expr>),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BinOp {
    Add,
    Sub,
    Mul,
    Div,
    Rem,
    Pow,
    Eq,
    Ne,
    Lt,
    Le,
    Gt,
    Ge,
    And,
    Or,
}

#[derive(Debug, thiserror::Error, PartialEq)]
#[error("formula parse error at byte {pos}: {msg} in `{src}`")]
pub struct ParseError {
    pub pos: usize,
    pub msg: String,
    pub src: String,
}

/// Resolves the language's free names during evaluation. Return `None` for
/// anything unknown — the evaluator records the name and the result becomes
/// unresolved instead of wrong.
pub trait Resolver {
    fn var(&self, name: &str) -> Option<f64>;
    /// Game-side helper functions; none are resolvable offline today.
    fn call(&self, _name: &str, _args: &[f64]) -> Option<f64> {
        None
    }
}

impl Expr {
    pub fn parse(src: &str) -> Result<Expr, ParseError> {
        let mut p = Parser { src, bytes: src.as_bytes(), pos: 0 };
        p.skip_ws();
        let e = p.or()?;
        p.skip_ws();
        if p.pos != p.bytes.len() {
            return Err(p.err("trailing input"));
        }
        Ok(e)
    }

    /// [`parse`](Self::parse), but recovers from the unbalanced-`)` typos a few
    /// live records carry: each orphan close-paren gets a `(` prepended, which
    /// restores the evidently intended "(everything before it)" grouping.
    pub fn parse_lenient(src: &str) -> Result<Expr, ParseError> {
        match Expr::parse(src) {
            Ok(e) => Ok(e),
            Err(first) => {
                let mut depth: i32 = 0;
                let mut orphans = 0;
                for b in src.bytes() {
                    match b {
                        b'(' => depth += 1,
                        b')' if depth == 0 => orphans += 1,
                        b')' => depth -= 1,
                        _ => {}
                    }
                }
                if orphans == 0 {
                    return Err(first);
                }
                let patched = format!("{}{}", "(".repeat(orphans), src);
                Expr::parse(&patched).map_err(|_| first)
            }
        }
    }

    /// Evaluates against `r`, collecting every unresolvable name into
    /// `unresolved`. Returns `None` iff anything was unresolved.
    pub fn eval(&self, r: &dyn Resolver, unresolved: &mut BTreeSet<String>) -> Option<f64> {
        match self {
            Expr::Num(n) => Some(*n),
            Expr::Var(name) => {
                let v = r.var(name);
                if v.is_none() {
                    unresolved.insert(name.clone());
                }
                v
            }
            Expr::Call(name, args) => {
                let mut vals = Vec::with_capacity(args.len());
                let mut ok = true;
                for a in args {
                    match a.eval(r, unresolved) {
                        Some(v) => vals.push(v),
                        None => ok = false,
                    }
                }
                // Language built-ins first (math, not game state), then the
                // context's game-helper resolution.
                let v = if ok {
                    match (name.as_str(), vals.as_slice()) {
                        ("FLOOR", [x]) => Some(x.floor()),
                        _ => r.call(name, &vals),
                    }
                } else {
                    None
                };
                if v.is_none() {
                    unresolved.insert(format!("{name}()"));
                }
                v
            }
            Expr::Neg(e) => e.eval(r, unresolved).map(|v| -v),
            Expr::Not(e) => e.eval(r, unresolved).map(|v| bool_num(v == 0.0)),
            Expr::Bin(op, a, b) => {
                // Both sides always evaluate (no short-circuit), so EVERY
                // unresolved name in a genuinely open expression is reported
                // — but a logical operator whose one side already DECIDES it
                // (`false && unknown`, `true || unknown`) is decided, and
                // the other side's gaps are not gaps of this expression: the
                // game never reads them either. That is what lets a grant
                // that branches on the target's kind read as "needs the
                // target's kind" and NOT as "needs some counter" that only
                // its dead branch mentions.
                let mut ua = BTreeSet::new();
                let mut ub = BTreeSet::new();
                let av = a.eval(r, &mut ua);
                let bv = b.eval(r, &mut ub);
                let decided = match op {
                    BinOp::And => (av == Some(0.0) || bv == Some(0.0)).then_some(0.0),
                    BinOp::Or => (av.is_some_and(|x| x != 0.0) || bv.is_some_and(|x| x != 0.0))
                        .then_some(1.0),
                    _ => None,
                };
                if let Some(v) = decided {
                    return Some(v);
                }
                unresolved.extend(ua);
                unresolved.extend(ub);
                let (a, b) = (av?, bv?);
                Some(match op {
                    BinOp::Add => a + b,
                    BinOp::Sub => a - b,
                    BinOp::Mul => a * b,
                    BinOp::Div => a / b,
                    BinOp::Rem => a % b,
                    BinOp::Pow => a.powf(b),
                    BinOp::Eq => bool_num(a == b),
                    BinOp::Ne => bool_num(a != b),
                    BinOp::Lt => bool_num(a < b),
                    BinOp::Le => bool_num(a <= b),
                    BinOp::Gt => bool_num(a > b),
                    BinOp::Ge => bool_num(a >= b),
                    BinOp::And => bool_num(a != 0.0 && b != 0.0),
                    BinOp::Or => bool_num(a != 0.0 || b != 0.0),
                })
            }
        }
    }

    /// Every free variable name in the expression (call names get a `()` suffix).
    pub fn free_names(&self, out: &mut BTreeSet<String>) {
        match self {
            Expr::Num(_) => {}
            Expr::Var(n) => {
                out.insert(n.clone());
            }
            Expr::Call(n, args) => {
                out.insert(format!("{n}()"));
                for a in args {
                    a.free_names(out);
                }
            }
            Expr::Neg(e) | Expr::Not(e) => e.free_names(out),
            Expr::Bin(_, a, b) => {
                a.free_names(out);
                b.free_names(out);
            }
        }
    }
}

/// Source text that [`Expr::parse`] reads back: every operator node fully
/// parenthesized, so no precedence is ever re-derived, and a number in
/// Rust's shortest round-trip decimal (never an exponent, which the grammar
/// lacks). What a rewritten formula needs to travel where the language
/// travels — a condition string on an effect.
///
/// Every tree the PARSER builds reads back as itself. A literal the grammar
/// cannot spell — negative (incl. `-0`) or non-finite, which only a rewrite
/// builds — reads back as the expression that makes it (`-(5)`, `1/0`,
/// `0/0`): the same value, never a free name.
impl fmt::Display for Expr {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Expr::Num(n) if n.is_nan() => f.write_str("(0/0)"),
            Expr::Num(n) if n.is_sign_negative() => write!(f, "(-{})", Expr::Num(-n)),
            Expr::Num(n) if n.is_infinite() => f.write_str("(1/0)"),
            Expr::Num(n) => write!(f, "{n}"),
            Expr::Var(name) => f.write_str(name),
            Expr::Call(name, args) => {
                write!(f, "{name}(")?;
                for (i, a) in args.iter().enumerate() {
                    if i > 0 {
                        f.write_str(",")?;
                    }
                    write!(f, "{a}")?;
                }
                f.write_str(")")
            }
            Expr::Neg(e) => write!(f, "(-{e})"),
            Expr::Not(e) => write!(f, "(!{e})"),
            Expr::Bin(op, a, b) => {
                let tok = match op {
                    BinOp::Add => "+",
                    BinOp::Sub => "-",
                    BinOp::Mul => "*",
                    BinOp::Div => "/",
                    BinOp::Rem => "%",
                    BinOp::Pow => "^",
                    BinOp::Eq => "==",
                    BinOp::Ne => "!=",
                    BinOp::Lt => "<",
                    BinOp::Le => "<=",
                    BinOp::Gt => ">",
                    BinOp::Ge => ">=",
                    BinOp::And => "&&",
                    BinOp::Or => "||",
                };
                write!(f, "({a}{tok}{b})")
            }
        }
    }
}

fn bool_num(b: bool) -> f64 {
    if b {
        1.0
    } else {
        0.0
    }
}

struct Parser<'a> {
    src: &'a str,
    bytes: &'a [u8],
    pos: usize,
}

impl<'a> Parser<'a> {
    fn err(&self, msg: impl fmt::Display) -> ParseError {
        ParseError { pos: self.pos, msg: msg.to_string(), src: self.src.to_string() }
    }

    fn skip_ws(&mut self) {
        while self.pos < self.bytes.len() && self.bytes[self.pos].is_ascii_whitespace() {
            self.pos += 1;
        }
    }

    fn eat(&mut self, tok: &str) -> bool {
        self.skip_ws();
        if self.src[self.pos..].starts_with(tok) {
            self.pos += tok.len();
            true
        } else {
            false
        }
    }

    fn peek(&mut self) -> Option<u8> {
        self.skip_ws();
        self.bytes.get(self.pos).copied()
    }

    fn or(&mut self) -> Result<Expr, ParseError> {
        let mut e = self.and()?;
        while self.eat("||") {
            e = Expr::Bin(BinOp::Or, Box::new(e), Box::new(self.and()?));
        }
        Ok(e)
    }

    fn and(&mut self) -> Result<Expr, ParseError> {
        let mut e = self.cmp()?;
        while self.eat("&&") {
            e = Expr::Bin(BinOp::And, Box::new(e), Box::new(self.cmp()?));
        }
        Ok(e)
    }

    fn cmp(&mut self) -> Result<Expr, ParseError> {
        let e = self.add()?;
        // Two-char operators before their one-char prefixes.
        for (tok, op) in [
            ("==", BinOp::Eq),
            ("!=", BinOp::Ne),
            (">=", BinOp::Ge),
            ("<=", BinOp::Le),
            (">", BinOp::Gt),
            ("<", BinOp::Lt),
        ] {
            if self.eat(tok) {
                return Ok(Expr::Bin(op, Box::new(e), Box::new(self.add()?)));
            }
        }
        Ok(e)
    }

    fn add(&mut self) -> Result<Expr, ParseError> {
        let mut e = self.mul()?;
        loop {
            if self.eat("+") {
                e = Expr::Bin(BinOp::Add, Box::new(e), Box::new(self.mul()?));
            } else if self.peek() == Some(b'-') && !self.src[self.pos..].starts_with("->") {
                self.pos += 1;
                e = Expr::Bin(BinOp::Sub, Box::new(e), Box::new(self.mul()?));
            } else {
                return Ok(e);
            }
        }
    }

    fn mul(&mut self) -> Result<Expr, ParseError> {
        let mut e = self.pow()?;
        loop {
            if self.eat("*") {
                e = Expr::Bin(BinOp::Mul, Box::new(e), Box::new(self.pow()?));
            } else if self.eat("/") {
                e = Expr::Bin(BinOp::Div, Box::new(e), Box::new(self.pow()?));
            } else if self.eat("%") {
                e = Expr::Bin(BinOp::Rem, Box::new(e), Box::new(self.pow()?));
            } else {
                return Ok(e);
            }
        }
    }

    fn pow(&mut self) -> Result<Expr, ParseError> {
        let base = self.unary()?;
        if self.eat("^") {
            // Right-associative: 2^3^2 = 2^(3^2).
            return Ok(Expr::Bin(BinOp::Pow, Box::new(base), Box::new(self.pow()?)));
        }
        Ok(base)
    }

    fn unary(&mut self) -> Result<Expr, ParseError> {
        if self.eat("-") {
            return Ok(Expr::Neg(Box::new(self.unary()?)));
        }
        // `!` but not `!=` (that can't start an expression anyway).
        self.skip_ws();
        if self.peek() == Some(b'!') && self.bytes.get(self.pos + 1) != Some(&b'=') {
            self.pos += 1;
            return Ok(Expr::Not(Box::new(self.unary()?)));
        }
        self.atom()
    }

    fn atom(&mut self) -> Result<Expr, ParseError> {
        match self.peek() {
            Some(b'(') => {
                self.pos += 1;
                let e = self.or()?;
                if !self.eat(")") {
                    return Err(self.err("expected `)`"));
                }
                Ok(e)
            }
            Some(c) if c.is_ascii_digit() || c == b'.' => self.number(),
            Some(c) if c.is_ascii_alphabetic() || c == b'_' => self.ident(),
            other => Err(self.err(format!("unexpected {:?}", other.map(char::from)))),
        }
    }

    fn number(&mut self) -> Result<Expr, ParseError> {
        let start = self.pos;
        while self.bytes.get(self.pos).is_some_and(|c| c.is_ascii_digit() || *c == b'.') {
            self.pos += 1;
        }
        let num =
            self.src[start..self.pos].parse::<f64>().map(Expr::Num).map_err(|e| self.err(e))?;
        // Implicit multiplication: a number immediately (no whitespace)
        // followed by an identifier, as in `0.1TRG_B_HP` (live data).
        if self.bytes.get(self.pos).is_some_and(|c| c.is_ascii_alphabetic() || *c == b'_') {
            let rhs = self.ident()?;
            return Ok(Expr::Bin(BinOp::Mul, Box::new(num), Box::new(rhs)));
        }
        Ok(num)
    }

    fn ident(&mut self) -> Result<Expr, ParseError> {
        let start = self.pos;
        while self.bytes.get(self.pos).is_some_and(|c| c.is_ascii_alphanumeric() || *c == b'_') {
            self.pos += 1;
        }
        let name = self.src[start..self.pos].to_string();
        if self.peek() == Some(b'(') {
            self.pos += 1;
            let mut args = Vec::new();
            if self.peek() != Some(b')') {
                loop {
                    args.push(self.or()?);
                    if !self.eat(",") {
                        break;
                    }
                }
            }
            if !self.eat(")") {
                return Err(self.err("expected `)` after call args"));
            }
            return Ok(Expr::Call(name, args));
        }
        Ok(Expr::Var(name))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    struct Map(HashMap<&'static str, f64>);
    impl Resolver for Map {
        fn var(&self, name: &str) -> Option<f64> {
            self.0.get(name).copied()
        }
    }

    fn eval(src: &str, vars: &[(&'static str, f64)]) -> (Option<f64>, BTreeSet<String>) {
        let e = Expr::parse(src).unwrap();
        let mut un = BTreeSet::new();
        let v = e.eval(&Map(vars.iter().copied().collect()), &mut un);
        (v, un)
    }

    #[test]
    fn display_reads_back_to_the_same_tree() {
        for src in [
            "isOwnerProduceRelatedEffect&&!relationTargetIsAlly&&HP<REL_TRG_HP",
            "-(((L==1)*0.05*DMG_MUL)+((L==2)*0.06*DMG_MUL))",
            "B_DEF*(1*FLOOR((((1-HP_PERC)/0.15))))/100",
            "(1-0.45)^N%3",
            "AllyTeamHeroCountWithFactionId(producerFactionId)>1||A!=2",
            "0.0000001*TRG_HP>=2*HP",
        ] {
            let e = Expr::parse(src).unwrap();
            assert_eq!(Expr::parse(&e.to_string()).unwrap(), e, "{src} → {e}");
        }
    }

    /// Literals only a rewrite builds read back as the expression that
    /// makes them — the same value, never a free name.
    #[test]
    fn display_spells_literals_the_grammar_lacks() {
        let num = |n: f64| Expr::Num(n);
        let back = |e: &Expr| Expr::parse(&e.to_string()).unwrap();
        let value = |e: &Expr| {
            let mut un = BTreeSet::new();
            let v = e.eval(&Map(HashMap::new()), &mut un);
            assert!(un.is_empty(), "{e} reads a name: {un:?}");
            v.unwrap()
        };
        for n in [-2.5, -0.0, 1e-7, 1e21, 0.1 + 0.2, f64::INFINITY, f64::NEG_INFINITY] {
            let v = value(&back(&num(n)));
            assert!(v == n && v.is_sign_negative() == n.is_sign_negative(), "{n} → {v}");
        }
        assert!(value(&back(&num(f64::NAN))).is_nan());
        assert_eq!(back(&num(-2.5)), Expr::Neg(Box::new(num(2.5))));
        // A negative literal under a binary minus stays one operand.
        let e = Expr::Bin(BinOp::Sub, Box::new(num(1.0)), Box::new(num(-2.0)));
        assert_eq!(value(&back(&e)), 3.0);
    }

    #[test]
    fn plain_multiplier() {
        // Kael A2 shape (validated against the live capture).
        let (v, un) = eval("4.65*ATK", &[("ATK", 3000.0)]);
        assert!((v.unwrap() - 13950.0).abs() < 1e-9);
        assert!(un.is_empty());
    }

    #[test]
    fn boolean_gates_and_branches() {
        let src = "((!targetIsBoss)*(0.02*X)*REL)+((targetIsBoss)*0.03*THP)";
        let (v, un) =
            eval(src, &[("targetIsBoss", 1.0), ("X", 5.0), ("REL", 100.0), ("THP", 50000.0)]);
        assert_eq!(v, Some(1500.0));
        assert!(un.is_empty());
    }

    #[test]
    fn level_selector_sum() {
        let src = "((L==1)*0.05*M)+((L==2)*0.075*M)";
        let (v, _) = eval(src, &[("L", 2.0), ("M", 100.0)]);
        assert_eq!(v, Some(7.5));
    }

    #[test]
    fn conditions_parse_and_gate() {
        let (v, _) = eval("killed>0&&!ownerIsDying", &[("killed", 2.0), ("ownerIsDying", 0.0)]);
        assert_eq!(v, Some(1.0));
        let (v, _) = eval("A>=2||B<1", &[("A", 1.0), ("B", 0.5)]);
        assert_eq!(v, Some(1.0));
    }

    #[test]
    fn unresolved_is_reported_not_guessed() {
        let (v, un) = eval("0.3*DEALT_DMG", &[]);
        assert_eq!(v, None);
        assert!(un.contains("DEALT_DMG"));

        let (v, un) = eval("MAX*0.25*OwnerHasEffectOfKind(Freeze_KindId)", &[("MAX", 100.0)]);
        assert_eq!(v, None);
        assert!(un.contains("OwnerHasEffectOfKind()"));
    }

    #[test]
    fn pow_mod_implicit_mul_and_floor() {
        // All shapes taken from the full-corpus dump.
        let (v, _) = eval("(1-0.45)^N", &[("N", 2.0)]);
        assert!((v.unwrap() - 0.3025).abs() < 1e-9);
        let (v, _) = eval("T%3!=0", &[("T", 7.0)]);
        assert_eq!(v, Some(1.0));
        let (v, _) = eval("D>=0.1TRG", &[("D", 5.0), ("TRG", 40.0)]);
        assert_eq!(v, Some(1.0)); // 0.1TRG = 0.1 × 40
        let (v, un) = eval("FLOOR(L/2^(H-1))", &[("L", 5.0), ("H", 2.0)]);
        assert_eq!(v, Some(2.0)); // floor(5 / 2^1)
        assert!(un.is_empty());
    }

    #[test]
    fn lenient_recovers_orphan_close_paren() {
        // Mastery 500341's condition carries an unmatched `)` in the live
        // data; strict parsing refuses, lenient restores the grouping.
        let src = "A||B)&&C";
        assert!(Expr::parse(src).is_err());
        let e = Expr::parse_lenient(src).unwrap();
        let mut un = BTreeSet::new();
        let v = e.eval(&Map([("A", 0.0), ("B", 1.0), ("C", 1.0)].into_iter().collect()), &mut un);
        assert_eq!(v, Some(1.0)); // (A||B)&&C, not A||(B&&C)
    }

    #[test]
    fn unary_and_fraction_forms() {
        let (v, _) = eval("-2/3*M", &[("M", 3.0)]);
        assert_eq!(v, Some(-2.0));
        let (v, _) = eval("(-CHANGED/100)*THP", &[("CHANGED", -30.0), ("THP", 1000.0)]);
        assert_eq!(v, Some(300.0));
    }
}
