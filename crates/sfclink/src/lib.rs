//! Links Rüstmeister to SellfileCreator: decides the account's gear from SFC's
//! own `.sfc` recipe document (through the decision library SFC builds) and
//! serves gear data to SFC over the WebSocket protocol RSL Helper uses.

pub mod apply;
pub mod decide;
pub mod protocol;
pub mod server;
pub mod verdicts;
