//! Prices, levels and limits, from the same JSON file the web app uses.

use std::sync::LazyLock;

use pool_core::Item;
use serde::de::value::{Error as DeError, StrDeserializer};
use serde::de::IntoDeserializer;
use serde::Deserialize;

#[derive(Debug, Deserialize)]
pub struct CatalogItem {
    pub id: Item,
    pub price: i32,
    pub level: u32,
    pub free: bool,
    #[cfg(test)]
    per_rack: u8,
}

#[derive(Debug, Deserialize)]
pub struct Cosmetic {
    pub id: String,
    pub price: i32,
    pub level: u32,
}

impl Cosmetic {
    pub fn is_free(&self) -> bool {
        self.price == 0
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CosmeticKind {
    Hat,
    Cue,
    Cloth,
}

impl CosmeticKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Hat => "hat",
            Self::Cue => "cue",
            Self::Cloth => "cloth",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        [Self::Hat, Self::Cue, Self::Cloth].into_iter().find(|k| k.as_str() == s)
    }
}

#[derive(Debug, Deserialize)]
pub struct Catalog {
    pub loadout_slots: usize,
    /// Most copies of one consumable a player can hold.
    pub max_owned: i32,
    pub starting_chips: i32,
    items: Vec<CatalogItem>,
    hats: Vec<Cosmetic>,
    cues: Vec<Cosmetic>,
    cloths: Vec<Cosmetic>,
}

impl Catalog {
    pub fn item(&self, item: Item) -> Option<&CatalogItem> {
        self.items.iter().find(|i| i.id == item)
    }

    pub fn cosmetic(&self, kind: CosmeticKind, id: &str) -> Option<&Cosmetic> {
        let list = match kind {
            CosmeticKind::Hat => &self.hats,
            CosmeticKind::Cue => &self.cues,
            CosmeticKind::Cloth => &self.cloths,
        };
        list.iter().find(|c| c.id == id)
    }
}

/// `main` forces this at startup, so a broken file stops the boot and not a request.
pub static CATALOG: LazyLock<Catalog> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../web/src/lib/catalog.json")).expect("web/src/lib/catalog.json does not match the server's types")
});

pub fn parse_item(id: &str) -> Option<Item> {
    let de: StrDeserializer<'_, DeError> = id.into_deserializer();
    Item::deserialize(de).ok()
}

/// The item's id in JSON and in the database.
pub fn item_id(item: Item) -> String {
    match serde_json::to_value(item) {
        Ok(serde_json::Value::String(s)) => s,
        // Unit variants always serialize to strings.
        _ => unreachable!("Item is not a string enum"),
    }
}

/// How an owned cosmetic is stored and sent, e.g. "hat:tophat".
pub fn cosmetic_key(kind: CosmeticKind, id: &str) -> String {
    format!("{}:{id}", kind.as_str())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn catalog_should_list_every_core_item_once_with_the_same_limits() {
        for item in Item::ALL {
            let found: Vec<_> = CATALOG.items.iter().filter(|i| i.id == item).collect();
            assert_eq!(found.len(), 1, "{item:?}");
            assert_eq!((found[0].per_rack, found[0].free), (item.per_rack(), item.is_free()), "{item:?}");
        }
        assert_eq!(CATALOG.items.len(), Item::ALL.len());
    }

    #[test]
    fn only_free_items_should_cost_nothing() {
        assert!(CATALOG.items.iter().all(|i| i.price >= 0 && (i.price == 0) == i.free));
    }

    #[test]
    fn prices_should_be_non_negative_and_fit_a_full_purchase() {
        let cosmetics = CATALOG.hats.iter().chain(&CATALOG.cues).chain(&CATALOG.cloths);
        assert!(cosmetics.map(|c| c.price).all(|p| p >= 0));
        assert!(CATALOG.items.iter().all(|i| i.price.checked_mul(CATALOG.max_owned).is_some()));
    }

    #[test]
    fn item_ids_should_round_trip() {
        assert!(Item::ALL.into_iter().all(|i| parse_item(&item_id(i)) == Some(i)));
        assert_eq!((item_id(Item::Airhorn).as_str(), parse_item("nuke")), ("airhorn", None));
    }
}
