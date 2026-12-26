//! Reading value fields off a walker dump.
//!
//! Every `/inspect`-family answer has the same shape — `{fields:[{name, i32,
//! i64, string, …}]}` — and the walker emits a value-type field as a *hint*
//! read at the field's offset, at the width it guessed. That guess is often
//! wider than the field, which is why these readers exist as a family rather
//! than as one `get("i32")`:
//!
//! - A **C# `bool` is one byte**, so the upper three bytes of an `i32` hint
//!   belong to whatever sits next in the struct. Only the low byte is the
//!   value — verified live: alive veiled units read `IsDead = 256`, low byte
//!   0, not dead. Hence [`as_bool`]/[`field_bool`].
//! - A **32-bit field read as `i64`** drags in its neighbour the same way: an
//!   `IntProperty`'s `_value` is 32 bits, and a `List`'s `_size` has
//!   `_version` packed beside it. Hence [`field_i32_masked`].
//! - A **`LongProperty` really is 64 bits** (silver totals pass 2^31), so it
//!   must NOT be masked. Hence [`field_i64`].
//!
//! Picking the wrong one of those is a silent wrong number, so the rule lives
//! here once instead of being re-derived at each call site.
//! See `docs/reference/data/battle-engine.md`.
//!
//! Two flavours, because callers genuinely differ: the `field_*` functions
//! return `Option` (a missing field is news — "the panel is not open" is told
//! from "it is off"), while [`battle`] wraps them to default to `0`/`false`
//! for the battle reader, where a snapshot of ~1500 turns cannot stop for one
//! absent field.

use serde_json::Value;

/// The dump key holding a walked object's fields, and the per-field value
/// hints. .NET/walker shape, not game constants.
const FIELDS: &str = "fields";
const NAME: &str = "name";
const I32: &str = "i32";
const I64: &str = "i64";
/// The dump key holding a primitive array's elements.
const VALUES: &str = "values";

/// A `List<T>`'s element count field.
pub const SIZE: &str = "_size";

/// A C# `bool` is one byte wide.
const BOOL_MASK: i64 = 0xFF;
/// A 32-bit field, when the walker's hint is wider.
const I32_MASK: i64 = 0xFFFF_FFFF;

/// Whether a dump is a walked object at all (vs. an error or a leaf).
pub fn has_fields(dump: &Value) -> bool {
    dump.get(FIELDS).is_some()
}

/// The raw entry for a named field.
pub fn field<'a>(dump: &'a Value, name: &str) -> Option<&'a Value> {
    dump.get(FIELDS)?.as_array()?.iter().find(|f| f.get(NAME).and_then(Value::as_str) == Some(name))
}

/// A field's `i32` hint, unmasked — for fields the walker sizes exactly.
pub fn field_i32(dump: &Value, name: &str) -> Option<i64> {
    field(dump, name)?.get(I32).and_then(Value::as_i64)
}

/// A 32-bit field, masked free of whatever neighbour the walker's wider hint
/// carried. Takes the `i64` hint when there is one, else the `i32`.
pub fn field_i32_masked(dump: &Value, name: &str) -> Option<i64> {
    let f = field(dump, name)?;
    let raw = f.get(I64).and_then(Value::as_i64).or_else(|| f.get(I32).and_then(Value::as_i64))?;
    Some(raw & I32_MASK)
}

/// A field's full 64 bits — for `LongProperty` and `Fixed` value-type structs.
pub fn field_i64(dump: &Value, name: &str) -> Option<i64> {
    // A compact dump leaves the `i64` out where it is the `i32`.
    let f = field(dump, name)?;
    f.get(I64).or_else(|| f.get(I32)).and_then(Value::as_i64)
}

/// The value of a C# `bool` carried in a wider hint.
pub fn as_bool(hint: i64) -> bool {
    hint & BOOL_MASK != 0
}

/// A C# `bool` field.
pub fn field_bool(dump: &Value, name: &str) -> Option<bool> {
    field_i32_masked(dump, name).map(as_bool)
}

/// A `List<T>`'s element count, read off its own dump.
pub(crate) fn list_len(dump: &Value) -> i64 {
    field_i32_masked(dump, SIZE).unwrap_or(0)
}

/// The elements of a primitive array (`Int32[]`), which the walker answers
/// as `values` rather than as fields; empty when the dump holds none.
pub(crate) fn int_values(dump: &Value) -> Vec<i64> {
    dump.get(VALUES)
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_i64)
        .collect()
}

/// A named member's `value` in an `/inspect` or `/appmodel-inspect` dump (its
/// `members`).
pub fn member<'a>(dump: &'a Value, name: &str) -> Option<&'a Value> {
    dump.get("members")?
        .as_array()?
        .iter()
        .find(|m| m.get(NAME).and_then(Value::as_str) == Some(name))?
        .get("value")
}

/// The same readers, defaulting instead of reporting absence — what the
/// battle snapshot wants, where one missing field must not sink the frame.
pub(crate) mod battle {
    use serde_json::Value;

    /// A field's `i32` hint, `0` when absent.
    pub(crate) fn field_i32(dump: &Value, name: &str) -> i64 {
        super::field_i32(dump, name).unwrap_or(0)
    }

    /// A C# `bool` field, `false` when absent.
    pub(crate) fn field_bool(dump: &Value, name: &str) -> bool {
        super::as_bool(field_i32(dump, name))
    }

    /// A field's full 64 bits, `0` when absent.
    pub(crate) fn field_i64(dump: &Value, name: &str) -> i64 {
        super::field_i64(dump, name).unwrap_or(0)
    }

    /// A `List<T>`'s element count, never negative.
    pub(crate) fn list_len(dump: &Value) -> i64 {
        field_i32(dump, super::SIZE).max(0)
    }
}
