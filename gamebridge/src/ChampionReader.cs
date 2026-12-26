using System.Text;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// Reads the account's champions in the shape RSL Helper feeds
    /// SellfileCreator — including each champion's equipped artifacts
    /// (slot → artifact id), which is how an artifact learns its wearer.
    /// </summary>
    internal static class ChampionReader
    {
        /// <summary>
        /// Where a hero keeps her learned masteries — from the SSOT, like every
        /// other game name the plugin walks.
        /// </summary>
        private static readonly string MasteryField = GameSurface.Str("paths.heroMasteryField");
        private static readonly string MasteriesListField =
            GameSurface.Str("paths.heroMasteriesListField");

        /// <summary>
        /// The relic hop's field names — all from the SSOT, see its
        /// `paths._heroRelicComment` for the two-hop shape and why the ids in
        /// between are INSTANCE ids rather than type ids.
        /// </summary>
        private static readonly string RelicIdsField = GameSurface.Str("statOracle.relicIdsField");
        private static readonly string RelicInstanceIdField =
            GameSurface.Str("paths.relicInstanceIdField");
        private static readonly string RelicTypeIdField = GameSurface.Str("paths.relicTypeIdField");
        private static readonly string RelicLevelField = GameSurface.Str("paths.relicLevelField");
        private static readonly string RelicRankField = GameSurface.Str("paths.relicRankField");
        private static readonly string RelicActivatedField =
            GameSurface.Str("paths.relicActivatedField");
        // The worn relic's gemstones: its slots, and the owned gemstone list
        // each slot's instance id resolves through (SSOT `relics._wornStonesComment`).
        private static readonly string SocketsField = GameSurface.Str("relics.socketsField");
        private static readonly string SocketShapeField = GameSurface.Str("relics.socketShapeField");
        private static readonly string SocketStoneIdField =
            GameSurface.Str("relics.socketStoneIdField");
        private static readonly string StoneIdField = GameSurface.Str("relics.stoneIdField");
        private static readonly string StoneTypeIdField = GameSurface.Str("relics.stoneTypeIdField");

        /// <summary>
        /// The hero row's own member names — from the embedded SSOT
        /// (paths.hero*Field), identical strings to what this reader always
        /// walked. The equipped-artifact map fields are the equipper's shared
        /// statics; the hero dictionary itself rides the existing
        /// paths.heroById dotted path.
        /// </summary>
        private static readonly string HeroByIdPath = GameSurface.Str("paths.heroById");
        private static readonly string HeroIdField = GameSurface.Str("paths.heroIdField");
        private static readonly string HeroTypePropField = GameSurface.Str("paths.heroTypePropField");
        private static readonly string HeroTypeRefField = GameSurface.Str("paths.heroTypeRefField");
        private static readonly string HeroTypeIdField = GameSurface.Str("paths.heroTypeIdField");
        private static readonly string HeroTypeRarityField =
            GameSurface.Str("paths.heroTypeRarityField");
        private static readonly string HeroLevelField = GameSurface.Str("paths.heroLevelField");
        private static readonly string HeroGradeField = GameSurface.Str("paths.heroGradeField");
        private static readonly string HeroEmpowerField = GameSurface.Str("paths.heroEmpowerField");
        private static readonly string HeroInStorageField =
            GameSurface.Str("paths.heroInStorageField");
        private static readonly string HeroInReserveField =
            GameSurface.Str("paths.heroInReserveField");
        private static readonly string HeroLockedField = GameSurface.Str("paths.heroLockedField");
        private static readonly string HeroMarkerField = GameSurface.Str("paths.heroMarkerField");
        private static readonly string HeroDoubleAscendField =
            GameSurface.Str("paths.heroDoubleAscendField");
        private static readonly string HeroBlessingIdField =
            GameSurface.Str("paths.heroBlessingIdField");
        private static readonly string HeroExperienceField =
            GameSurface.Str("leveling.heroExperienceField");

        /// <summary>
        /// The hero's skill list and its two members — from the SSOT
        /// (paths._heroSkillsComment): the level she has booked each skill to.
        /// </summary>
        private static readonly string HeroSkillsField = GameSurface.Str("paths.heroSkillsField");
        private static readonly string HeroSkillTypeIdField =
            GameSurface.Str("paths.heroSkillTypeIdField");
        private static readonly string HeroSkillLevelField =
            GameSurface.Str("paths.heroSkillLevelField");

        /// <summary>
        /// Reads every champion as JSON — or only the ones in `ids` (comma
        /// separated), the forced re-read a farm run makes after a battle: a
        /// level edit moves no counter, so the 60 s sync is all that sees it.
        /// An id the account no longer holds is simply absent. MUST be called OFF the main thread —
        /// it hops on per time slice itself so the game keeps rendering. Wrapping
        /// this in OnMainThread would deadlock (the outer callback would hold
        /// the pump its inner hops wait on).
        /// </summary>
        public static string All(string ids = null)
        {
            System.Collections.Generic.HashSet<int> wanted = null;
            if (!string.IsNullOrEmpty(ids))
            {
                wanted = new System.Collections.Generic.HashSet<int>();
                foreach (string part in ids.Split(','))
                    if (int.TryParse(part.Trim(), out int id) && id > 0) wanted.Add(id);
            }
            // Snapshot the hero set in ONE hop, then serialise in time slices —
            // the dictionary is never held open across hops, where the game
            // would be free to mutate it. A hero object that changes between
            // slices yields a stale row, which the next sync corrects.
            //
            // The three lookup indexes (relics by hero, relics by instance id,
            // equipped artifacts by hero) are built ONCE per read and reused by
            // every batch, each in its OWN hop so no single item does more than
            // one collection walk. They used to be rebuilt per batch — a fixed
            // cost per hop that made small batches unaffordable, when small
            // batches are what keeps the pump inside its frame budget.
            //
            // They are plain managed maps keyed by int, holding relic VALUES
            // (RelicRow is a copy) and game handles of the same kind the hero
            // snapshot already carries across hops — so this widens nothing
            // that was not already true of `snapshot` itself. A handle that
            // goes stale yields a stale row, which the next sync corrects.
            var snapshot = GameBridgePlugin.OnMainThreadTyped(() =>
            {
                object s = GameProbe.UserSession();
                if (s == null) return null;
                object heroById = Reflect.Path(s, HeroByIdPath);
                var list = new System.Collections.Generic.List<object>();
                foreach (object hero in Reflect.DictValues(heroById))
                    if (hero != null && (wanted == null || wanted.Contains(Reflect.IntOf(hero, HeroIdField))))
                        list.Add(hero);
                return list.ToArray();
            }, 30000, "heroes");
            if (snapshot == null) return Json.Error("no active session");

            // A session that goes away between hops fails the read rather than
            // silently dropping every champion's relic (see the slice loop's
            // same rule): an empty index would read as "nobody wears one".
            var relicIdsByHero = GameBridgePlugin.OnMainThreadTyped(() =>
            {
                object s = GameProbe.UserSession();
                return s == null ? null : RelicIdsByHero(s);
            }, 30000, "relicIds");
            var relicsById = GameBridgePlugin.OnMainThreadTyped(() =>
            {
                object s = GameProbe.UserSession();
                return s == null ? null : RelicsById(s);
            }, 30000, "relics");
            var stoneTypes = GameBridgePlugin.OnMainThreadTyped(() =>
            {
                object s = GameProbe.UserSession();
                return s == null ? null : StoneTypesById(s);
            }, 30000, "stones");
            var equippedByHero = GameBridgePlugin.OnMainThreadTyped(() =>
            {
                object s = GameProbe.UserSession();
                if (s == null) return null;
                return EquippedByHero(Reflect.Get(
                    ArtifactEquipper.ArtifactDataOf(s), ArtifactEquipper.EquipMapField));
            }, 30000, "equipped");
            if (relicIdsByHero == null || relicsById == null || stoneTypes == null
                || equippedByHero == null)
                return Json.Error("session went away mid-read");

            var sb = new StringBuilder(System.Math.Max(8192, snapshot.Length * 180));
            sb.Append("{\"champions\":[");
            bool first = true;

            // Rows go out in time slices (GameBridgePlugin.WalkInSlices): a
            // champion row walks masteries and relics, so a fixed count of
            // them stalled a slower machine far longer than a fast one.
            //
            // Every index a row needs was built in its own hop above; each
            // slice re-checks the session only to fail the read if it went
            // away mid-flight. That must FAIL the whole response, never
            // silently shorten it: the consumer treats `/champions` as the
            // authoritative roster and would delete every champion a dropped
            // slice held.
            bool whole = GameBridgePlugin.WalkInSlices(snapshot.Length,
                () => GameProbe.UserSession() != null,
                i =>
                {
                    if (!first) sb.Append(',');
                    first = false;
                    AppendChampion(
                        sb, snapshot[i], equippedByHero, relicIdsByHero, relicsById, stoneTypes);
                }, 30000, "rows");
            if (!whole)
                return Json.Error("session went away mid-read");

            sb.Append("]}");
            return sb.ToString();
        }

        private static void AppendChampion(
            StringBuilder sb,
            object hero,
            System.Collections.Generic.Dictionary<int, object> equippedByHero,
            System.Collections.Generic.Dictionary<int, object> relicIdsByHero,
            System.Collections.Generic.Dictionary<int, RelicRow> relicsById,
            System.Collections.Generic.Dictionary<int, int> stoneTypes)
        {
            int id = Reflect.IntOf(hero, HeroIdField);
            object heroType = Reflect.Get(hero, HeroTypePropField) ?? Reflect.Get(hero, HeroTypeRefField);

            sb.Append('{');
            sb.Append("\"id\":").Append(id);
            sb.Append(",\"typeId\":").Append(Reflect.IntOf(hero, HeroTypeIdField));
            sb.Append(",\"rarity\":").Append(Reflect.IntOf(heroType, HeroTypeRarityField));
            sb.Append(",\"grade\":").Append(Reflect.IntOf(hero, HeroGradeField)); // ascension stars
            sb.Append(",\"level\":").Append(Reflect.IntOf(hero, HeroLevelField));
            sb.Append(",\"empower\":").Append(Reflect.IntOf(hero, HeroEmpowerField));
            // XP gathered INSIDE the current level (0 at a level's start).
            sb.Append(",\"xp\":").Append(Reflect.IntOf(hero, HeroExperienceField));
            // WHERE the champion lives. The game keeps three flags and the UI
            // three places: the collection, the Vault (InStorage), and the
            // reserve vault — which the engine calls the Bathhouse, its own
            // slot pool bought with BuyHeroBathhouseSlotsCmd. Emitting both
            // flags keeps the one-of-three distinction the roster filter needs;
            // collapsing them would lose the reserve.
            sb.Append(",\"inStorage\":").Append(Reflect.BoolOf(hero, HeroInStorageField) ? "true" : "false");
            sb.Append(",\"inReserve\":").Append(Reflect.BoolOf(hero, HeroInReserveField) ? "true" : "false");
            sb.Append(",\"locked\":").Append(Reflect.BoolOf(hero, HeroLockedField) ? "true" : "false");
            // In-game marker/tag the player assigned (0 = none; missing member reads 0).
            sb.Append(",\"marker\":").Append(Reflect.IntOf(hero, HeroMarkerField));
            // Blessing / double-ascension — SFC reads the grade only from the
            // nested `doubleAscend.grade` path, so emit it nested (a flat field
            // is silently ignored and the grade is lost). blessingId says WHICH
            // blessing (the optimizer's effect rows map it to its grant skill);
            // a missing member reads 0 = none.
            object dad = Reflect.Get(hero, HeroDoubleAscendField);
            // WHICH blessing: BlessingId is a Nullable<int> (confirmed live
            // via the dictionary-key inspector path) — the plain
            // read hits the il2cpp Nullable accessor trap and yields 0/garbage,
            // so it goes through the boxed-value-aware reader.
            sb.Append(",\"doubleAscend\":{\"grade\":")
              .Append(Reflect.IntOf(dad, HeroGradeField))
              .Append(",\"blessingId\":")
              .Append(Reflect.NullableInt(dad, HeroBlessingIdField))
              .Append('}');

            sb.Append(",\"artifacts\":{");
            object equipped;
            if (!equippedByHero.TryGetValue(id, out equipped)) equipped = null;
            AppendEquipped(sb, equipped);
            sb.Append('}');

            // The learned mastery ids. The roster row is what the sync DIFFS to
            // decide whether a champion's stat sheets need re-reading, and
            // nothing else on it moves when picks change — so without this a
            // mastery change was invisible and a stale sheet survived every
            // later sync (Rhaia the Mourned, 15
            // masteries in game, an empty list in the app). Emitted as the ids
            // themselves rather than a count, because a respec that swaps one
            // node for another keeps the count identical — and because they are
            // the very list the mastery UI wants.
            sb.Append(",\"masteries\":[");
            AppendMasteries(sb, hero);
            sb.Append(']');

            // The level she has BOOKED each skill to (both metamorph kits),
            // so the optimizer can score a skill at the level she actually
            // has rather than assuming every book is read (the Scenario tab's
            // Max booked switch).
            sb.Append(",\"skills\":[");
            AppendSkills(sb, hero);
            sb.Append(']');

            // WHICH relic she wears — absent when she owns none.
            object relicIds;
            if (!relicIdsByHero.TryGetValue(id, out relicIds)) relicIds = null;
            AppendRelic(sb, relicIds, relicsById, stoneTypes);

            sb.Append('}');
        }

        /// <summary>Letters and digits only — safe to embed in JSON unquoted-escaped.</summary>
        private static bool IsPlainIdentifier(string s)
        {
            if (string.IsNullOrEmpty(s)) return false;
            foreach (char c in s)
                if (!char.IsLetterOrDigit(c) && c != '_') return false;
            return true;
        }

        /// <summary>
        /// Hero id → that hero's owned-relic INSTANCE id list, built once per
        /// batch. The dict is small but
        /// a roster is not, and re-scanning it per
        /// champion is the very O(n²) <see cref="RelicsById"/> was written to
        /// avoid — so both relic reads are indexed the same way.
        /// </summary>
        private static System.Collections.Generic.Dictionary<int, object> RelicIdsByHero(object session)
        {
            var map = new System.Collections.Generic.Dictionary<int, object>();
            object byHero = Reflect.Path(session, GameSurface.Str("paths.heroRelicsPath"));
            if (byHero == null) return map;
            foreach (var (key, value) in Reflect.DictEntries(byHero))
            {
                int heroId = Reflect.Int(key);
                if (heroId <= 0) continue;
                map[heroId] = Reflect.Get(value, RelicIdsField);
            }
            return map;
        }

        /// <summary>
        /// The hero's learned mastery ids (500xxx skill ids), in the game's own
        /// order. `MasteryData` RESOLVES NULL until the first mastery is
        /// learned, so a champion without any writes an empty list.
        /// </summary>
        private static void AppendMasteries(StringBuilder sb, object hero)
        {
            object data = Reflect.Get(hero, MasteryField);
            if (data == null) return;
            object list = Reflect.Get(data, MasteriesListField);
            if (list == null) return;
            bool first = true;
            foreach (object entry in Reflect.IndexList(list))
            {
                int masteryId = Reflect.Int(entry);
                if (masteryId <= 0) continue;
                if (!first) sb.Append(',');
                first = false;
                sb.Append(masteryId);
            }
        }

        /// <summary>
        /// The hero's skills as {typeId, level} — the SkillType id the corpus
        /// knows and its booked level. A reference-typed list, so the plain
        /// element walk is safe (the SSOT says so; masteries walk the same way).
        /// </summary>
        private static void AppendSkills(StringBuilder sb, object hero)
        {
            object list = Reflect.Get(hero, HeroSkillsField);
            if (list == null) return;
            bool first = true;
            foreach (object skill in Reflect.IndexList(list))
            {
                if (skill == null) continue;
                int typeId = Reflect.IntOf(skill, HeroSkillTypeIdField);
                if (typeId <= 0) continue;
                if (!first) sb.Append(',');
                first = false;
                sb.Append("{\"typeId\":").Append(typeId)
                  .Append(",\"level\":").Append(Reflect.IntOf(skill, HeroSkillLevelField))
                  .Append('}');
            }
        }

        /// <summary>
        /// One owned relic, flattened to what the roster row carries.
        /// </summary>
        private readonly struct RelicRow
        {
            public readonly int TypeId;
            public readonly int Level;
            public readonly string Rank;
            public readonly bool Activated;
            /// <summary>The worn relic's slots in the game's order: shape and
            /// gemstone INSTANCE id (0 = empty). Null for a relic not worn.</summary>
            public readonly (string Shape, int StoneId)[] Slots;
            public RelicRow(int typeId, int level, string rank, bool activated,
                (string, int)[] slots)
            {
                TypeId = typeId; Level = level; Rank = rank; Activated = activated;
                Slots = slots;
            }
        }

        /// <summary>
        /// Owned-relic INSTANCE id → the relic itself, built once per batch.
        /// Per-champion scanning of a 394-entry list across a 1,600-champion
        /// roster is the same O(n²) the artifact map already pays; the relic
        /// hop does not have to repeat that mistake.
        /// </summary>
        private static System.Collections.Generic.Dictionary<int, RelicRow> RelicsById(object session)
        {
            var map = new System.Collections.Generic.Dictionary<int, RelicRow>();
            object list = Reflect.Path(session, GameSurface.Str("paths.relicsListPath"));
            if (list == null) return map;
            foreach (object relic in Reflect.IndexList(list))
            {
                if (relic == null) continue;
                int instanceId = Reflect.IntOf(relic, RelicInstanceIdField);
                if (instanceId <= 0) continue;
                // Nullable<bool> in the model, like BlessingId's Nullable<int>
                // — the plain read hits the il2cpp accessor trap.
                bool activated = Reflect.NullableBool(relic, RelicActivatedField);
                map[instanceId] = new RelicRow(
                    Reflect.IntOf(relic, RelicTypeIdField),
                    Reflect.IntOf(relic, RelicLevelField),
                    Reflect.StringOf(relic, RelicRankField),
                    activated,
                    // Only a worn relic's slots: the roster row carries no other.
                    activated ? SlotsOf(relic) : null);
            }
            return map;
        }

        /// <summary>
        /// A relic's gem slots, in order: the shape's enum name and the
        /// gemstone's instance id (a Nullable&lt;int&gt;, 0 when empty).
        /// </summary>
        private static (string, int)[] SlotsOf(object relic)
        {
            var slots = new System.Collections.Generic.List<(string, int)>();
            foreach (object socket in Reflect.IndexList(Reflect.Get(relic, SocketsField)))
                slots.Add((Reflect.StringOf(socket, SocketShapeField),
                    (int)Reflect.NullableInt(socket, SocketStoneIdField)));
            return slots.ToArray();
        }

        /// <summary>
        /// Owned gemstone INSTANCE id → its kind (type id), built once per read
        /// in its own hop, the way the relic index is.
        /// </summary>
        private static System.Collections.Generic.Dictionary<int, int> StoneTypesById(object session)
        {
            var map = new System.Collections.Generic.Dictionary<int, int>();
            object list = Reflect.Path(session, GameSurface.Str("relics.stonesListPath"));
            foreach (object stone in Reflect.IndexList(list))
            {
                int id = Reflect.IntOf(stone, StoneIdField);
                if (id > 0) map[id] = Reflect.IntOf(stone, StoneTypeIdField);
            }
            return map;
        }

        /// <summary>
        /// The relic the champion WEARS. A hero may hold several, but only the
        /// activated one is worn — the game's own HeroActivatedRelicsLimit is 1
        /// (static data), and every owner read live had
        /// IsActivated true. Falls back to the single held relic when none is
        /// flagged, so a model that stops setting the flag degrades to the old
        /// "her only relic" answer rather than to nothing.
        /// </summary>
        private static void AppendRelic(
            StringBuilder sb,
            object relicIdsList,
            System.Collections.Generic.Dictionary<int, RelicRow> byInstance,
            System.Collections.Generic.Dictionary<int, int> stoneTypes)
        {
            if (relicIdsList == null) return;
            bool found = false;
            RelicRow worn = default;
            int wornId = 0;
            int held = 0;
            foreach (object entry in Reflect.IndexList(relicIdsList))
            {
                int instanceId = Reflect.Int(entry);
                if (instanceId <= 0 || !byInstance.TryGetValue(instanceId, out var row)) continue;
                held++;
                if (row.Activated) { worn = row; wornId = instanceId; found = true; break; }
                if (held == 1) { worn = row; wornId = instanceId; }
            }
            if (!found && held != 1) return;
            // The relic's own instance id: what the Relics page joins its
            // wearer by (two champions can wear the same kind at one level).
            sb.Append(",\"relic\":{\"id\":").Append(wornId)
              .Append(",\"typeId\":").Append(worn.TypeId)
              .Append(",\"level\":").Append(worn.Level)
              .Append(",\"activated\":").Append(worn.Activated ? "true" : "false");
            // RelicRank is an enum, so its name is a bare identifier — but a
            // model that ever hands back something else must not be able to
            // break the JSON, so anything unexpected is dropped rather than
            // embedded raw.
            if (IsPlainIdentifier(worn.Rank))
                sb.Append(",\"rank\":\"").Append(worn.Rank).Append('"');
            // Its gemstones, slot by slot: the shape, and the kind of the
            // gemstone in it (absent when the slot is empty). A shape that is
            // not a plain enum name is dropped like the rank above.
            if (worn.Slots != null)
            {
                sb.Append(",\"stones\":[");
                for (int i = 0; i < worn.Slots.Length; i++)
                {
                    if (i > 0) sb.Append(',');
                    var (shape, stoneId) = worn.Slots[i];
                    sb.Append('{');
                    bool any = false;
                    if (IsPlainIdentifier(shape))
                    {
                        sb.Append("\"shape\":\"").Append(shape).Append('"');
                        any = true;
                    }
                    if (stoneId > 0 && stoneTypes.TryGetValue(stoneId, out int kind) && kind > 0)
                        sb.Append(any ? "," : "").Append("\"typeId\":").Append(kind);
                    sb.Append('}');
                }
                sb.Append(']');
            }
            sb.Append('}');
        }

        /// <summary>
        /// Indexes ArtifactDataByHeroId as heroId → ArtifactIdByKind, ONCE.
        ///
        /// This used to be a scan per champion — the map is not int-indexable
        /// through reflection, so finding one hero's entry meant walking every
        /// entry, 1,499 times over. That O(n²) was the whole cost of the read
        /// (/pump-stats: a ~40 ms floor no batch size could shift, because
        /// shrinking batches does not make a quadratic scan smaller). It is
        /// the same trap the relic indexes above already exist to avoid.
        /// </summary>
        private static System.Collections.Generic.Dictionary<int, object> EquippedByHero(object byHero)
        {
            var map = new System.Collections.Generic.Dictionary<int, object>();
            if (byHero == null) return map;
            foreach (var (key, value) in Reflect.DictEntries(byHero))
            {
                int heroId = Reflect.Int(key);
                if (heroId > 0) map[heroId] = Reflect.Get(value, ArtifactEquipper.SlotByKindField);
            }
            return map;
        }

        private static void AppendEquipped(StringBuilder sb, object slotToArtifact)
        {
            if (slotToArtifact == null) return;
            bool first = true;
            foreach (var (slot, artifactId) in Reflect.DictEntries(slotToArtifact))
            {
                int id = Reflect.Int(artifactId);
                if (id <= 0) continue;
                if (!first) sb.Append(',');
                first = false;
                sb.Append('"').Append(Reflect.Int(slot)).Append("\":").Append(id);
            }
        }
    }
}
