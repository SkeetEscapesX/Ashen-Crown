using System;
using System.Collections.Generic;
using UnityEngine;

namespace AshenCrown
{
    public partial class SimulationController
    {
        private readonly float[] senseBias = new float[8];
        private readonly float[] senseScore = new float[8];
        private readonly List<string> feudScratch = new List<string>(8);

        // ------------------------------------------------------------------
        // Community, feuds & warbands
        // ------------------------------------------------------------------
        private string FeudKey(string a, string b)
        {
            return string.CompareOrdinal(a, b) < 0 ? a + "|" + b : b + "|" + a;
        }

        public string FeudsKey(string a, string b) { return FeudKey(a, b); }

        private void SetFeud(string a, string b, bool on, bool log)
        {
            if (a == null || b == null || a == b) return;
            string key = FeudKey(a, b);
            if (on)
            {
                bool fresh = !feuds.Contains(key);
                if (fresh) feudUntil[key] = time + 24f + rand.NextFloat() * 26f;
                feuds.Add(key);
                if (fresh && log && a != "outlaw" && b != "outlaw")
                {
                    Clan ca, cb;
                    if (clanMap.TryGetValue(a, out ca) && clanMap.TryGetValue(b, out cb))
                        Log("Clan Feud Declared", "The " + ca.name + " and the " + cb.name + " are locked in a declared feud. Old grievances harden into raids, and blood will be answered with blood until the quarrel cools.", "war", true);
                }
            }
            else
            {
                feuds.Remove(key);
                feudUntil.Remove(key);
            }
        }

        private bool IsHostile(NeuralAgent a, NeuralAgent b)
        {
            if (b == null || b.dead || a == b) return false;
            if (a.clan == b.clan) return false;
            if (a.clan == "outlaw" || b.clan == "outlaw") return true;
            if (IsTruceOfYears()) return false;
            return feuds.Contains(FeudKey(a.clan, b.clan));
        }

        private void AutoFeuds()
        {
            if (IsTruceOfYears()) return;
            for (int i = 0; i < 3; i++)
            {
                for (int j = i + 1; j < 3; j++)
                {
                    Clan a = clans[i], b = clans[j];
                    string key = FeudKey(a.id, b.id);
                    if (feuds.Contains(key)) continue;
                    NeuralAgent la = FindAgentById(a.leaderId);
                    NeuralAgent lb = FindAgentById(b.leaderId);
                    if (la == null || lb == null || la.dead || lb.dead) continue;
                    float aggr = (la.genome.aggression + lb.genome.aggression) * 0.5f;
                    float hungry = (la.hunger + lb.hunger) / 200f;
                    float pressure = droughtT > 0f ? 0.25f : 0f;
                    float chance = (0.0006f + aggr * 0.0009f + hungry * 0.0012f + pressure * 0.004f) * 4f;
                    if (rand.NextFloat() < chance)
                    {
                        SetFeud(a.id, b.id, true, true);
                    }
                }
            }
        }

        private void UpdateFeudsAndWarbands(float dt)
        {
            autoFeudsT -= dt;
            if (autoFeudsT <= 0f)
            {
                autoFeudsT = 1.2f;
                AutoFeuds();
            }
            // Expire old feuds
            if (feudUntil.Count > 0)
            {
                feudScratch.Clear();
                foreach (KeyValuePair<string, float> kv in feudUntil) feudScratch.Add(kv.Key);
                for (int i = 0; i < feudScratch.Count; i++)
                {
                    string key = feudScratch[i];
                    float until;
                    if (!feudUntil.TryGetValue(key, out until) || time < until) continue;
                    bool warbandActive = false;
                    for (int w = 0; w < warbands.Count; w++)
                    {
                        Warband wb = warbands[w];
                        if (wb.state == "disbanded") continue;
                        if (FeudKey(wb.clan, wb.targetClan) == key) { warbandActive = true; break; }
                    }
                    if (warbandActive) { feudUntil[key] = time + 20f; continue; }
                    if (feuds.Contains(key))
                    {
                        SetFeud(key.Split('|')[0], key.Split('|')[1], false, false);
                        feuds.Remove(key);
                        if (feudScratch.Count < 9) Log("Peace Is Sworn", "Bloodshed cools at last. Wounds are bound, grain is shared, and for a season the paths are quiet.", "duel", false);
                    }
                }
            }
            // Muster war bands when feuds burn
            warbandCheckT -= dt;
            if (warbandCheckT <= 0f)
            {
                warbandCheckT = 2f;
                for (int ci = 0; ci < 3; ci++)
                {
                    Clan c = clans[ci];
                    if (c.pop < 9 || time < c.nextWarAt) continue;
                    bool has = false;
                    for (int w = 0; w < warbands.Count; w++) if (warbands[w].clan == c.id && warbands[w].state != "disbanded") { has = true; break; }
                    if (has) continue;
                    string rivalId = null;
                    for (int cj = 0; cj < 3; cj++)
                    {
                        if (cj == ci) continue;
                        if (feuds.Contains(FeudKey(c.id, clans[cj].id))) { rivalId = clans[cj].id; break; }
                    }
                    if (rivalId == null || rand.NextFloat() > 0.35f) continue;
                    MusterWarband(c, rivalId);
                }
            }
            // Advance war bands
            for (int wi = 0; wi < warbands.Count; wi++)
            {
                Warband wb = warbands[wi];
                if (wb.state == "disbanded") continue;
                // purge dead members
                for (int mi = wb.members.Count - 1; mi >= 0; mi--)
                {
                    NeuralAgent ma = FindAgentById(wb.members[mi]);
                    if (ma == null || ma.dead) wb.members.RemoveAt(mi);
                }
                if (wb.members.Count == 0) { RemoveWarband(wb, "wiped"); continue; }
                NeuralAgent leader = FindAgentById(wb.leaderId);
                if (leader == null || leader.dead || leader.warbandId != wb.id)
                {
                    NeuralAgent next = FindAgentById(wb.members[0]);
                    if (next != null) { wb.leaderId = next.id; leader = next; }
                }
                if (wb.members.Count <= Math.Max(2, Mathf.CeilToInt(wb.started * 0.5f)) && wb.state != "returning" && wb.state != "muster")
                {
                    wb.state = "returning";
                    Log("A Warband Breaks", wb.name + " is cut down to a handful — " + wb.casualties + " have fallen. The survivors fall back toward camp.", "war", false);
                }
                // keep feud alive while war band marches
                SetFeud(wb.clan, wb.targetClan, true, false);

                if (wb.state == "march" || wb.state == "siege")
                {
                    Holding targetHolding = null;
                    if (wb.targetHoldingId != null) holdingMap.TryGetValue(wb.targetHoldingId, out targetHolding);
                    if (targetHolding == null || targetHolding.ownerClan == wb.clan)
                    {
                        targetHolding = NearestHoldingOfClan(wb.x, wb.z, wb.targetClan);
                        wb.targetHoldingId = targetHolding != null ? targetHolding.id : null;
                    }
                    if (targetHolding == null) { wb.state = "returning"; }
                    else
                    {
                        float dx = targetHolding.x - wb.x, dz = targetHolding.z - wb.z;
                        float d = Mathf.Sqrt(dx * dx + dz * dz);
                        if (wb.state == "march")
                        {
                            if (d > 5f)
                            {
                                float step = Mathf.Min(d - 4.5f, 1.45f * dt);
                                wb.x += dx / d * step; wb.z += dz / d * step;
                                Vector3 cw = SimMath.ClampWorld(new Vector3(wb.x, 0f, wb.z));
                                wb.x = cw.x; wb.z = cw.z;
                                wb.facing = Mathf.Atan2(dx, dz);
                            }
                            else
                            {
                                wb.state = "siege"; wb.siegeTimer = 0f;
                                Log("A Siege Is Laid", wb.name + " closes around " + targetHolding.name + ". Fire and iron are readied.", "war", false);
                            }
                        }
                        else if (wb.state == "siege")
                        {
                            wb.siegeTimer += dt;
                            if (wb.siegeTimer >= 6f)
                            {
                                float steal = Mathf.Min(targetHolding.wealth, 8f + rand.NextFloat() * 8f);
                                targetHolding.wealth = Mathf.Max(0f, targetHolding.wealth - steal);
                                treasury = Mathf.Min(999999f, treasury + steal);
                                Log("A Holding Is Raided", wb.name + " breaks into " + targetHolding.name + " and carries off stores and silver. Smoke rises over the holding.", "war", true);
                                wb.state = "returning";
                                wb.targetHoldingId = null;
                            }
                        }
                    }
                }
                else if (wb.state == "returning")
                {
                    float dx = wb.homeX - wb.x, dz = wb.homeZ - wb.z;
                    float d = Mathf.Sqrt(dx * dx + dz * dz);
                    if (d > 2.5f)
                    {
                        float step = Mathf.Min(d, 1.2f * dt);
                        wb.x += dx / d * step; wb.z += dz / d * step;
                        Vector3 cw = SimMath.ClampWorld(new Vector3(wb.x, 0f, wb.z));
                        wb.x = cw.x; wb.z = cw.z;
                        wb.facing = Mathf.Atan2(dx, dz);
                    }
                    if (d <= 2.5f || time - wb.created > 240f)
                    {
                        RemoveWarband(wb, "returned");
                        continue;
                    }
                }
                wb.y = SimMath.GroundHeight(wb.x, wb.z);
                UpdateWarbandFormation(wb, dt);
            }
        }

        private Holding NearestHoldingOfClan(float x, float z, string clanId)
        {
            Holding best = null;
            float bestD = float.MaxValue;
            for (int i = 0; i < holdings.Count; i++)
            {
                Holding h = holdings[i];
                if (h.ownerClan != clanId) continue;
                float d = SimMath.Dist(h.x, h.z, x, z);
                if (d < bestD) { bestD = d; best = h; }
            }
            return best;
        }

        private void MusterWarband(Clan c, string rivalId)
        {
            Clan rival = clanMap.ContainsKey(rivalId) ? clanMap[rivalId] : null;
            if (rival == null) return;
            Holding target = NearestHoldingOfClan(c.center.x, c.center.y, rivalId);
            if (target == null) return;
            Warband wb = new Warband
            {
                id = ++warbandSeq, clan = c.id, name = c.name + " Warband",
                x = c.center.x, y = SimMath.GroundHeight(c.center.x, c.center.y), z = c.center.y,
                homeX = c.center.x, homeZ = c.center.y, state = "march",
                targetClan = rivalId, targetHoldingId = target.id, created = time, started = 0
            };
            NeuralAgent chosenLeader = FindAgentById(c.leaderId);
            if (chosenLeader == null || chosenLeader.dead || chosenLeader.isGuard || chosenLeader.warbandId > 0) chosenLeader = null;
            int want = Mathf.Clamp(3 + c.pop / 12, 4, 7);
            for (int i = 0; i < agents.Count && wb.members.Count < want; i++)
            {
                NeuralAgent a = agents[i];
                if (a.dead || a.clan != c.id || !a.IsAdult || a.isGuard || a.royalTroop || a.warbandId > 0) continue;
                if (chosenLeader != null && a.id == chosenLeader.id && wb.members.Count > 0) continue;
                if (chosenLeader == null) { chosenLeader = a; }
                a.warbandId = wb.id;
                a.ClearTargets();
                a.action = ActionKind.Move;
                if (a.weapon == null) a.weapon = wb.members.Count % 2 == 0 ? "spear" : "club";
                wb.members.Add(a.id);
            }
            if (wb.members.Count < 3 || chosenLeader == null)
            {
                for (int i = 0; i < wb.members.Count; i++)
                {
                    NeuralAgent a = FindAgentById(wb.members[i]);
                    if (a != null) a.warbandId = 0;
                }
                return;
            }
            wb.leaderId = chosenLeader.id;
            wb.started = wb.members.Count;
            wb.facing = Mathf.Atan2(target.x - wb.x, target.z - wb.z);
            warbands.Add(wb);
            c.nextWarAt = time + 95f + rand.NextFloat() * 45f;
            Log("A Warband Musters", chosenLeader.name + " of the " + c.name + " raises the clan banner. " + wb.members.Count + " armed followers gather in shield-line and bow, bound for " + target.name + ".", "war", true);
        }

        private void UpdateWarbandFormation(Warband wb, float dt)
        {
            float fx = Mathf.Sin(wb.facing), fz = Mathf.Cos(wb.facing);
            float rx = Mathf.Cos(wb.facing), rz = -Mathf.Sin(wb.facing);
            for (int i = 0; i < wb.members.Count; i++)
            {
                NeuralAgent a = FindAgentById(wb.members[i]);
                if (a == null || a.dead) continue;
                int row = i / 3, col = i % 3;
                float lateral = (col - 1) * 0.95f;
                float forward = 0.95f - row * 0.95f;
                float tx = wb.x + rx * lateral + fx * forward;
                float tz = wb.z + rz * lateral + fz * forward;
                Vector3 cw = SimMath.ClampWorld(new Vector3(tx, 0f, tz));
                tx = cw.x; tz = cw.z;
                float dx = tx - a.x, dz = tz - a.z;
                float d = Mathf.Sqrt(dx * dx + dz * dz);
                if (d > 0.12f)
                {
                    float distStep = d > 2.5f ? 2.4f : 1.5f;
                    float step = Mathf.Min(d, distStep * dt);
                    a.x += dx / d * step; a.z += dz / d * step;
                    Vector3 acw = SimMath.ClampWorld(new Vector3(a.x, 0f, a.z));
                    a.x = acw.x; a.z = acw.z;
                    a.moving = true; a.walkSpeed = step / Mathf.Max(0.001f, dt);
                    a.phase += dt * (3.5f + a.walkSpeed * 2.6f);
                }
                else { a.moving = false; a.walkSpeed = 0f; }
                a.y = SimMath.GroundHeight(a.x, a.z);
                a.facing = wb.facing;
                a.action = ActionKind.Attack;
                a.working = 0.35f;
                // Battle line: strike nearby enemies
                if (a.attackCd <= 0f)
                {
                    NeuralAgent foe = NearestHostile(a, 2.5f);
                    if (foe != null)
                    {
                        a.attackCd = 1.3f + rand.NextFloat() * 0.45f;
                        AttackAgent(a, foe, foe.warbandId > 0 && foe.id == wb.leaderId ? 0.25f : 0.35f);
                    }
                }
            }
        }

        private void RemoveWarband(Warband wb, string reason)
        {
            if (wb.state == "disbanded") return;
            wb.state = "disbanded";
            for (int i = 0; i < wb.members.Count; i++)
            {
                NeuralAgent a = FindAgentById(wb.members[i]);
                if (a == null || a.dead) continue;
                a.warbandId = 0; a.ClearTargets();
                a.action = ActionKind.Idle; a.moving = false; a.working = 0f;
                a.thinkTimer = 0.05f + rand.NextFloat() * 0.2f;
            }
            warbands.Remove(wb);
            Clan c = clanMap.ContainsKey(wb.clan) ? clanMap[wb.clan] : null;
            if (c != null) c.nextWarAt = Mathf.Max(c.nextWarAt, time + (reason == "returned" ? 95f : 75f));
            if (reason == "returned") Log("The Warband Returns", wb.name + " comes home from the wars. " + wb.casualties + " did not return; the rest lay down shield and bow.", "war", false);
            else if (reason == "wiped") Log("A Warband Is Destroyed", wb.name + " is destroyed to the last warrior. Its banner is trampled in the mud.", "war", true);
        }

        // ------------------------------------------------------------------
        // Agent biology, brain & actions
        // ------------------------------------------------------------------
        private void UpdateAgents(float dt)
        {
            for (int i = 0; i < agents.Count; i++)
            {
                NeuralAgent a = agents[i];
                if (a.dead) continue;
                if (a.age > a.lifespan) { KillAgent(a, "old age", null); continue; }
                a.age += dt / 60f; // 1 year ≈ 60 seconds, matching the web simulation
                a.mateCd = Mathf.Max(0f, a.mateCd - dt);
                a.attackCd = Mathf.Max(0f, a.attackCd - dt);
                a.dopamine = Mathf.Max(0f, a.dopamine - dt * 0.3f);
                float fearDecay = 1.4f + a.loyalty * 0.01f;
                if (a.copingTrait == CopingTrait.Paranoid) fearDecay *= 0.55f;
                else if (a.copingTrait == CopingTrait.Berserk) fearDecay *= 1.3f;
                a.fear = Mathf.Max(0f, a.fear - dt * fearDecay);
                a.working = Mathf.Max(0f, a.working - dt);
                if (a.immune > 0f) a.immune = Mathf.Max(0f, a.immune - dt);

                if (a.pendingReward > 0.02f || a.pendingReward < -0.02f)
                {
                    a.brain.Reinforce(a.pendingReward);
                    a.pendingReward = 0f;
                }

                UpdateMentalBreak(a, dt);
                UpdateCharacterWear(a, dt);

                // Physiology — same constants and winter lethality as the web sim.
                bool winter = seasonIndex == 3;
                bool wetNow = wet > 0.25f && !frozen;
                bool nearFire = NearWarmStructure(a, 7f);
                float coldAmbient = winter ? 0.34f : nightFactor * 0.17f + (wetNow ? 0.12f : 0f);
                float coldGain = coldAmbient - (nearFire ? 0.92f : 0f) - (a.cloak ? 0.15f : 0f) - (a.armor > 0f ? 0.05f : 0f) - 0.035f;
                if (a.working > 0f) coldGain -= 0.06f;
                if (coldGain > 0f) a.cold = Mathf.Min(100f, a.cold + coldGain * dt * 3.6f);
                else a.cold = Mathf.Max(0f, a.cold + coldGain * dt * 6.2f);
                if (a.cold > 88f) a.health -= dt * 0.55f * (1.2f - a.genome.coldResist);
                if (a.hunger >= 100f) a.health -= dt * 1.35f;
                if (a.infection > 0f)
                {
                    a.health -= dt * (0.9f + (1f - a.genome.diseaseResist) * 1.15f);
                    if (rand.NextFloat() < dt * 0.11f)
                    {
                        NeuralAgent other = NearestClanmate(a, 2.8f, false, 0f, 100f);
                        if (other != null && other.infection <= 0f && other.immune <= 0f && rand.NextFloat() < (1.3f - other.genome.diseaseResist))
                            other.infection = 14f + rand.NextFloat() * 11f;
                    }
                }
                else if (a.hunger < 75f && a.cold < 70f && a.health < a.maxHealth)
                {
                    a.health = Mathf.Min(a.maxHealth, a.health + dt * (0.5f + (nearFire ? 0.6f : 0f)));
                }
                float hungerRate = 0.52f * (0.65f + a.genome.metabolism * 0.75f) * (winter ? 1.24f : 1f) * (1f + (a.action == ActionKind.Flee ? 0.5f : 0f));
                a.hunger = Mathf.Min(100f, a.hunger + dt * hungerRate);
                if (a.food > 0.05f && a.hunger > 42f)
                {
                    float bite = Mathf.Min(a.food, dt * 0.6f);
                    a.food -= bite;
                    a.hunger = Mathf.Max(0f, a.hunger - bite * 24f);
                    if (a.hunger < 45f) a.AddReward(0.18f);
                }
                if (a.health <= 0f && !a.dead)
                {
                    string cause = a.infection > 0f ? "plague" : (a.cold > 82f ? "cold" : (a.scars > 5 ? "wounds" : "hunger"));
                    KillAgent(a, cause, null);
                    continue;
                }

                if (a.isGuard) { UpdateGuardsInAgentLoop(a, dt); continue; }
                if (a.royalTroop) continue; // updated in UpdateRoyalTroops
                if (a.warbandId > 0) continue;

                a.thinkTimer -= dt;
                if (a.thinkTimer <= 0f) ChooseAction(a);
                ExecuteAction(a, dt);
            }
        }

        private bool NearWarmStructure(NeuralAgent a, float radius)
        {
            for (int i = 0; i < structures.Count; i++)
            {
                Structure s = structures[i];
                if (!s.built) continue;
                StructureInfo info;
                if (!StructureDefs.TryGetValue(s.type, out info) || info.warm <= 0f) continue;
                if (SimMath.Dist(s.x, s.z, a.x, a.z) <= radius) return true;
            }
            return false;
        }

        private Structure NearestWarmPlace(NeuralAgent a)
        {
            Structure best = null;
            float bestD = float.MaxValue;
            for (int i = 0; i < structures.Count; i++)
            {
                Structure s = structures[i];
                if (!s.built) continue;
                StructureInfo info;
                if (!StructureDefs.TryGetValue(s.type, out info) || info.warm <= 0f) continue;
                float d = SimMath.Dist(s.x, s.z, a.x, a.z);
                if (s.clan != a.clan) d *= 1.6f;
                if (d < bestD) { bestD = d; best = s; }
            }
            return best;
        }

        private Structure NearestStructure(NeuralAgent a, int typeCode, float maxDist)
        {
            Structure best = null;
            float bestD = maxDist * maxDist;
            for (int i = 0; i < structures.Count; i++)
            {
                Structure s = structures[i];
                if (!s.built) continue;
                if (!StructureMatches(s.type, typeCode)) continue;
                float dx = s.x - a.x, dz = s.z - a.z;
                float d = dx * dx + dz * dz;
                if (d < bestD) { bestD = d; best = s; }
            }
            return best;
        }

        private static bool StructureMatches(string type, int code)
        {
            switch (code)
            {
                case 0: return type == "campfire" || type == "kiln" || type == "forge" || type == "shrine";
                case 1: return type == "kiln" || type == "forge";
                case 2: return type == "campfire" || type == "workshop" || type == "shrine";
                case 3: return type == "farm";
                case 4: return type == "stone_circle";
                default: return false;
            }
        }

        private NeuralAgent NearestClanmate(NeuralAgent a, float maxDist, bool oppositeSex, float minAge, float maxAge)
        {
            NeuralAgent best = null;
            float bestD = maxDist * maxDist;
            for (int i = 0; i < agents.Count; i++)
            {
                NeuralAgent o = agents[i];
                if (o.dead || o == a || o.clan != a.clan) continue;
                if (oppositeSex && (o.female == a.female || o.age < minAge || o.age > maxAge || o.mateCd > 0f || a.mateCd > 0f)) continue;
                float dx = o.x - a.x, dz = o.z - a.z;
                float d = dx * dx + dz * dz;
                if (d < bestD) { bestD = d; best = o; }
            }
            return best;
        }

        private NeuralAgent NearestHostile(NeuralAgent a, float maxDist)
        {
            NeuralAgent best = null;
            float bestD = maxDist * maxDist;
            for (int i = 0; i < agents.Count; i++)
            {
                NeuralAgent o = agents[i];
                if (o.dead || o == a) continue;
                if (!IsHostile(a, o) && !(o.action == ActionKind.Attack && o.targetAgent == a)) continue;
                float dx = o.x - a.x, dz = o.z - a.z;
                float d = dx * dx + dz * dz;
                if (d < bestD) { bestD = d; best = o; }
            }
            return best;
        }

        private Animal NearestAnimal(NeuralAgent a, float maxDist)
        {
            Animal best = null;
            float bestD = maxDist * maxDist;
            for (int i = 0; i < animals.Count; i++)
            {
                Animal an = animals[i];
                if (!an.alive) continue;
                float dx = an.x - a.x, dz = an.z - a.z;
                float d = dx * dx + dz * dz;
                if (d < bestD) { bestD = d; best = an; }
            }
            return best;
        }

        private ResourceNode NearestResource(NeuralAgent a, string query, float maxDist)
        {
            ResourceNode best = null;
            float bestD = maxDist * maxDist;
            for (int i = 0; i < resources.Count; i++)
            {
                ResourceNode n = resources[i];
                if (!n.alive || n.amount <= 0.05f) continue;
                if (!ResourceMatches(n.kind, query)) continue;
                float dx = n.x - a.x, dz = n.z - a.z;
                float d = dx * dx + dz * dz;
                if (d < bestD) { bestD = d; best = n; }
            }
            return best;
        }

        private static bool ResourceMatches(string kind, string query)
        {
            if (query == "food") return kind == "berry" || kind == "grain";
            if (query == "wood") return kind == "tree";
            return kind == query;
        }

        private bool AnyResourceNear(NeuralAgent a, string query, float radius)
        {
            float r2 = radius * radius;
            for (int i = 0; i < resources.Count; i++)
            {
                ResourceNode n = resources[i];
                if (!n.alive || n.amount <= 0.05f) continue;
                if (!ResourceMatches(n.kind, query)) continue;
                float dx = n.x - a.x, dz = n.z - a.z;
                if (dx * dx + dz * dz < r2) return true;
            }
            return false;
        }

        private ResourceNode NearestRune(NeuralAgent a, float maxDist)
        {
            ResourceNode best = null;
            float bestD = maxDist * maxDist;
            for (int i = 0; i < runestones.Count; i++)
            {
                ResourceNode r = runestones[i];
                float dx = r.x - a.x, dz = r.z - a.z;
                float d = dx * dx + dz * dz;
                if (d < bestD) { bestD = d; best = r; }
            }
            if (best != null) return best;
            // neutral stone circle counts as a standing stone site
            for (int i = 0; i < structures.Count; i++)
            {
                Structure s = structures[i];
                if (s.type != "stone_circle") continue;
                float dx = s.x - a.x, dz = s.z - a.z;
                float d = dx * dx + dz * dz;
                if (d < bestD) { bestD = d; }
            }
            return best;
        }

        private void Sense(NeuralAgent a)
        {
            float threatD = 13f;
            bool threat = false;
            Vector2 threatPos = new Vector2(a.x, a.z);
            if (!IsTruceOfYears() || a.clan == "outlaw")
            {
                for (int i = 0; i < agents.Count; i++)
                {
                    NeuralAgent o = agents[i];
                    if (o.dead || o == a) continue;
                    if (!IsHostile(a, o)) continue;
                    float dx = o.x - a.x, dz = o.z - a.z;
                    float d = Mathf.Sqrt(dx * dx + dz * dz);
                    if (d < threatD) { threatD = d; threat = true; threatPos = new Vector2(o.x, o.z); }
                }
            }
            a.sensedThreat = threat ? 1f : 0f;
            a.sensedThreatPos = threatPos;
            Clan c = clanMap.ContainsKey(a.clan) ? clanMap[a.clan] : null;
            float homeD = c != null ? SimMath.Dist(a.x, a.z, c.center.x, c.center.y) : 0f;
            float waterD = Mathf.Abs(a.x - SimMath.RiverX(a.z));
            int crowd = 0;
            for (int i = 0; i < agents.Count; i++)
            {
                NeuralAgent o = agents[i];
                if (o.dead || o == a || o.clan != a.clan) continue;
                if (SimMath.Dist(o.x, o.z, a.x, a.z) < 6f) crowd++;
            }
            float[] inp = a.sensedInputs;
            inp[0] = a.hunger / 100f;
            inp[1] = a.cold / 100f;
            inp[2] = 1f - a.stamina / 100f;
            inp[3] = a.fear / 100f;
            inp[4] = 1f - a.health / Mathf.Max(1f, a.maxHealth);
            inp[5] = a.dominance / 100f;
            inp[6] = a.greed / 100f;
            inp[7] = a.loyalty / 100f;
            inp[8] = SimMath.Clamp01(a.food / 6f);
            inp[9] = SimMath.Clamp01(a.wood / 8f);
            inp[10] = SimMath.Clamp01(a.stone / 8f);
            inp[11] = SimMath.Clamp01(a.iron / 6f);
            inp[12] = (IsTruceOfYears() && a.clan != "outlaw") ? 0f : SimMath.Clamp01(threat ? 1f - threatD / 13f : 0f);
            inp[13] = SimMath.Clamp01(1f - waterD / 12f);
            inp[14] = SimMath.Clamp01(1f - homeD / 26f);
            inp[15] = nightFactor;
            inp[16] = SimMath.Clamp01(crowd / 6f);
            inp[17] = a.genome.curiosity;
        }

        private void ComputeBias(NeuralAgent a)
        {
            Structure site = ActiveSite(a.clan);
            bool siteNeed = false;
            bool hasSiteMats = false;
            if (site != null)
            {
                StructureInfo si;
                if (StructureDefs.TryGetValue(site.type, out si))
                {
                    float[] needs = { si.needWood, si.needStone, si.needIron, si.needClay };
                    for (int m = 0; m < 4; m++)
                    {
                        if (site.have[m] < needs[m])
                        {
                            siteNeed = true;
                            if (InventoryOf(a, m) > 0.3f) hasSiteMats = true;
                        }
                    }
                }
            }
            bool missingMats = false;
            TechDef nextTech = NextUnknownTech();
            if (nextTech != null && !HasMatsForTech(a, nextTech)) missingMats = true;
            if (!knows.Contains("fire") && (a.wood < 2f || a.stone < 2f)) missingMats = true;
            if (site != null && !hasSiteMats && siteNeed) missingMats = true;
            bool nearFire = NearWarmStructure(a, 7f);
            bool hasFireOwn = HasStructure(a.clan, "campfire");
            float weaponBonus = WeaponBonus(a.weapon);
            float craftChance = 0f;
            for (int i = 0; i < TechOrder.Length; i++)
            {
                string id = TechOrder[i];
                if (knows.Contains(id)) continue;
                TechDef td = GetTech(id);
                if (td == null) continue;
                bool reqOk = true;
                for (int r = 0; r < td.requires.Length; r++) if (!knows.Contains(td.requires[r])) { reqOk = false; break; }
                if (!reqOk) continue;
                if (!HasMatsForTech(a, td)) continue;
                if (TechContextOk(a, td)) { craftChance = 1f; break; }
            }
            bool hasGearMats = (knows.Contains("tools") && a.wood >= 1f && a.stone >= 1f && (string.IsNullOrEmpty(a.weapon) || weaponBonus < 1.5f)) ||
                               (knows.Contains("hunting") && a.hide >= 1f && !a.cloak) ||
                               (knows.Contains("forging") && a.iron >= 2f);
            float aggr = (a.genome.aggression + (a.clan == "outlaw" ? 0.25f : 0f) + (feuds.Count > 0 ? 0.15f : 0f)) * (a.IsChild ? 0.5f : 1f);
            float hungry = a.hunger / 100f;
            float coldF = a.cold / 100f;
            float tired = 1f - a.stamina / 100f;
            float sick = a.infection > 0f ? 1f : 0f;
            float loyalty = a.loyalty / 100f;
            float greed = a.greed / 100f;
            float sociability = a.genome.sociability;
            bool mateNear = NearestClanmate(a, 10f, true, 15f, 46f) != null;
            bool runeNear = NearestRune(a, 7f) != null;
            bool nearSocialHub = NearestStructure(a, 2, 7f) != null;
            int totalInvMats = 0;
            float matsTotal = a.wood + a.stone + a.iron + a.clay;
            if (matsTotal > 0.1f) totalInvMats = 1;

            senseBias[0] = hungry * 1.35f + (a.food < 1f ? 0.45f : 0f) + (AnyResourceNear(a, "food", 16f) ? 0.42f : 0f) + 0.14f + (a.hunger > 70f ? 0.35f : 0f);
            senseBias[1] = (siteNeed && !hasSiteMats ? 0.4f : 0f) + (site != null && site.type == "campfire" ? 0.3f : 0f) + (missingMats ? 0.62f : 0f) + greed * 0.2f + (hasSiteMats ? 0.24f : 0f) + 0.1f;
            senseBias[2] = coldF * 0.66f + tired * 0.34f + (1f - a.health / 100f) * 0.24f + (nearFire ? 0.5f : 0.04f) + (hasFireOwn && !nearFire ? 0.12f : 0f) - (hungry > 0.62f ? 0.45f : 0f) + sick * 0.15f;
            senseBias[3] = (1f - a.fear / 100f) * 0.18f + sociability * 0.32f + (mateNear ? 0.58f : 0f) + (runeNear && knows.Contains("fire") ? 0.35f : 0f) + (nearSocialHub ? 0.22f : 0f);
            senseBias[4] = (site != null ? 0.86f : 0f) + (hasSiteMats ? 0.6f : 0f) + (siteNeed && totalInvMats > 0 ? 0.28f : 0f) + loyalty * 0.08f + (coldF > 0.35f && site != null ? 0.12f : 0f) + (site != null && site.type == "campfire" ? 0.75f : 0f);
            senseBias[5] = craftChance * 0.82f + (hasGearMats ? 0.3f : 0f) + a.genome.curiosity * 0.2f + (nearFire ? 0.08f : 0f) + 0.06f;
            senseBias[6] = aggr * 0.62f + a.dominance / 100f * 0.26f + (a.sensedThreat > 0f ? 0.45f : 0f) + (!string.IsNullOrEmpty(a.weapon) ? 0.22f : 0f) + (hungry > 0.55f ? 0.16f : 0f) + (knows.Contains("tools") ? 0.1f : 0f);
            senseBias[7] = a.fear / 100f * 1.05f + (a.sensedThreat > 0f ? 0.7f : 0f) + (a.health < 38f ? 0.5f : 0f) + (sick > 0f ? 0.15f : 0f) + (a.clan == "outlaw" ? 0.06f : 0f);
            if (IsTruceOfYears() && a.clan != "outlaw")
            {
                senseBias[0] += 0.55f;
                senseBias[1] += 0.25f;
                senseBias[4] += 0.68f;
                if (site != null && (site.type == "campfire" || site.type == "workshop")) senseBias[4] += 0.3f;
                if (!knows.Contains("fire")) senseBias[5] += 0.7f; else senseBias[5] += 0.16f;
                senseBias[6] -= 0.42f;
                senseBias[7] -= 0.24f;
            }
            ModifyBiasForTraits(a, senseBias);
        }

        private void ChooseAction(NeuralAgent agent)
        {
            Sense(agent);
            float[] outputs = agent.brain.Forward(agent.sensedInputs);
            ComputeBias(agent);
            int prev = -1;
            for (int i = 0; i < BrainConstants.Out; i++) if (BrainConstants.Actions[i] == agent.action) prev = i;
            if (prev >= 0) senseBias[prev] += 0.2f;
            int best = 0;
            for (int i = 0; i < BrainConstants.Out; i++)
            {
                float sc = outputs[i] + senseBias[i] + (rand.NextFloat() - 0.5f) * 0.22f;
                senseScore[i] = sc;
                if (sc > senseScore[best]) best = i;
            }
            if (rand.NextFloat() < agent.explore * (0.2f + (1f - Mathf.Min(1f, agent.age / 20f)) * 0.35f))
                best = rand.RangeInt(0, BrainConstants.Out);
            agent.explore = Mathf.Max(0.025f, agent.explore * 0.997f);
            agent.action = BrainConstants.Actions[best];
            agent.lastChoice = best;
            SetupAction(agent);
            float tp = targetDummyFor(agent);
            float walk = tp / 1.4f + 0.35f;
            switch (agent.action)
            {
                case ActionKind.Forage: agent.thinkTimer = Mathf.Min(14f, Mathf.Max(0.9f, walk) + rand.NextFloat() * 0.3f); break;
                case ActionKind.Gather: agent.thinkTimer = Mathf.Min(24f, Mathf.Max(0.9f, walk) + rand.NextFloat() * 0.3f); break;
                case ActionKind.Build: agent.thinkTimer = Mathf.Min(22f, Mathf.Max(1.25f, walk) + rand.NextFloat() * 0.3f); break;
                case ActionKind.Craft:
                case ActionKind.Rest:
                case ActionKind.Socialize: agent.thinkTimer = Mathf.Min(14f, Mathf.Max(0.75f, walk) + rand.NextFloat() * 0.3f); break;
                case ActionKind.Attack: agent.thinkTimer = Mathf.Min(10f, Mathf.Max(0.8f, walk) + rand.NextFloat() * 0.3f); break;
                default: agent.thinkTimer = 0.55f + rand.NextFloat() * 0.4f; break;
            }
        }

        private float targetDummyFor(NeuralAgent a)
        {
            if (a.targetResource != null) return SimMath.Dist(a.x, a.z, a.targetResource.x, a.targetResource.z);
            if (a.targetStructure != null) return SimMath.Dist(a.x, a.z, a.targetStructure.x, a.targetStructure.z);
            if (a.targetAgent != null) return SimMath.Dist(a.x, a.z, a.targetAgent.x, a.targetAgent.z);
            if (a.targetAnimal != null) return SimMath.Dist(a.x, a.z, a.targetAnimal.x, a.targetAnimal.z);
            if (a.hasTargetPoint) return SimMath.Dist(a.x, a.z, a.targetPoint.x, a.targetPoint.y);
            return 0f;
        }

        private void SetupAction(NeuralAgent a)
        {
            a.ClearTargets();
            Clan c = clanMap[a.clan];
            switch (a.action)
            {
                case ActionKind.Forage:
                {
                    ResourceNode n = NearestResource(a, "food", 58f);
                    if (n != null) { a.targetResource = n; break; }
                    Structure farm = NearestStructure(a, 3, 58f);
                    if (farm != null) { a.targetStructure = farm; break; }
                    SetWanderPoint(a, 8f, 16f);
                    break;
                }
                case ActionKind.Gather:
                {
                    Structure site = ActiveSite(a.clan);
                    string want = null;
                    if (site != null)
                    {
                        StructureInfo si;
                        if (StructureDefs.TryGetValue(site.type, out si))
                        {
                            if (site.have[0] < si.needWood && a.wood < si.needWood - site.have[0]) want = "wood";
                            else if (site.have[1] < si.needStone && a.stone < si.needStone - site.have[1]) want = "stone";
                            else if (site.have[2] < si.needIron && a.iron < si.needIron - site.have[2]) want = "iron";
                            else if (site.have[3] < si.needClay && a.clay < si.needClay - site.have[3]) want = "clay";
                        }
                    }
                    if (want == null)
                    {
                        TechDef next = NextUnknownTech();
                        if (next != null)
                        {
                            if (next.needHide > 0f && a.hide < next.needHide) want = "animal";
                            else if (next.needWood > 0f && a.wood < next.needWood) want = "wood";
                            else if (next.needStone > 0f && a.stone < next.needStone) want = "stone";
                            else if (next.needIron > 0f && a.iron < next.needIron) want = "iron";
                            else if (next.needClay > 0f && a.clay < next.needClay) want = "clay";
                        }
                    }
                    if (want == null && !knows.Contains("fire")) want = "wood";
                    if (want == "animal")
                    {
                        Animal an = NearestAnimal(a, 55f);
                        if (an != null) { a.targetAnimal = an; break; }
                        ResourceNode food = NearestResource(a, "food", 50f);
                        if (food != null) { a.targetResource = food; break; }
                    }
                    if (want != null)
                    {
                        ResourceNode n = NearestResource(a, want, 60f);
                        if (n != null) { a.targetResource = n; break; }
                    }
                    if (knows.Contains("fire") && !a.cloak && a.hide < 1f)
                    {
                        Animal an = NearestAnimal(a, 55f);
                        if (an != null) { a.targetAnimal = an; break; }
                    }
                    SetWanderPoint(a, 10f, 14f);
                    break;
                }
                case ActionKind.Rest:
                {
                    Structure warm = NearestWarmPlace(a);
                    if (warm != null) a.targetStructure = warm;
                    else { a.hasTargetPoint = true; a.targetPoint = new Vector2(c.center.x + (rand.NextFloat() - 0.5f) * 3f, c.center.y + (rand.NextFloat() - 0.5f) * 3f); }
                    break;
                }
                case ActionKind.Socialize:
                {
                    NeuralAgent mate = NearestClanmate(a, 22f, true, 15f, 46f);
                    NeuralAgent partner = mate != null ? mate : NearestClanmate(a, 22f, false, 0f, 100f);
                    if (partner != null) a.targetAgent = partner;
                    else { a.hasTargetPoint = true; a.targetPoint = new Vector2(c.center.x + (rand.NextFloat() - 0.5f) * 5f, c.center.y + (rand.NextFloat() - 0.5f) * 5f); }
                    break;
                }
                case ActionKind.Build:
                {
                    Structure site = ActiveSite(a.clan);
                    if (site != null) a.targetStructure = site;
                    else { a.hasTargetPoint = true; a.targetPoint = new Vector2(c.center.x + (rand.NextFloat() - 0.5f) * 4f, c.center.y + (rand.NextFloat() - 0.5f) * 4f); }
                    break;
                }
                case ActionKind.Craft:
                    break;
                case ActionKind.Attack:
                {
                    NeuralAgent hostile = NearestHostile(a, 24f);
                    Animal an = NearestAnimal(a, 24f);
                    bool wantHide = !a.cloak && a.hide < 1f;
                    if (an != null && (hostile == null || a.hunger > 45f || wantHide || !knows.Contains("tools"))) { a.targetAnimal = an; }
                    else if (hostile != null) { a.targetAgent = hostile; }
                    else if (an != null) { a.targetAnimal = an; }
                    else
                    {
                        Clan rival = null;
                        for (int i = 0; i < 3; i++) if (clans[i].id != a.clan) { rival = clans[i]; break; }
                        a.hasTargetPoint = true;
                        if (rival != null) a.targetPoint = new Vector2(rival.center.x + (rand.NextFloat() - 0.5f) * 6f, rival.center.y + (rand.NextFloat() - 0.5f) * 6f);
                        else a.targetPoint = new Vector2(a.x, a.z);
                    }
                    break;
                }
                case ActionKind.Flee:
                {
                    a.hasTargetPoint = true;
                    Vector2 away;
                    if (a.sensedThreat > 0f && (a.sensedThreatPos.x != a.x || a.sensedThreatPos.y != a.z))
                    {
                        float dx = a.x - a.sensedThreatPos.x, dz = a.z - a.sensedThreatPos.y;
                        float len = Mathf.Max(0.01f, Mathf.Sqrt(dx * dx + dz * dz));
                        away = new Vector2(a.x + dx / len * 12f, a.z + dz / len * 12f);
                    }
                    else
                    {
                        float ang = rand.NextFloat() * 6.28f;
                        away = new Vector2(a.x + Mathf.Cos(ang) * 10f, a.z + Mathf.Sin(ang) * 10f);
                    }
                    Vector3 cw = SimMath.ClampWorld(new Vector3(away.x, 0f, away.y));
                    a.targetPoint = new Vector2(cw.x, cw.z);
                    break;
                }
                default:
                    break;
            }
        }

        private void SetWanderPoint(NeuralAgent a, float minR, float maxR)
        {
            float ang = rand.NextFloat() * 6.28f;
            float rad = minR + rand.NextFloat() * (maxR - minR);
            float x = a.x + Mathf.Cos(ang) * rad, z = a.z + Mathf.Sin(ang) * rad;
            Vector3 cw = SimMath.ClampWorld(new Vector3(x, 0f, z));
            a.hasTargetPoint = true;
            a.targetPoint = new Vector2(cw.x, cw.z);
        }

        private void MoveToward(NeuralAgent a, float tx, float tz, float speed, float dt)
        {
            float dx = tx - a.x, dz = tz - a.z;
            float d = Mathf.Sqrt(dx * dx + dz * dz);
            if (d < 0.001f) { a.moving = false; a.walkSpeed = 0f; return; }
            float sp = speed;
            if (SimMath.IsWater(a.x, a.z))
            {
                if (frozen) sp *= 0.86f;
                else { sp *= 0.56f; a.cold = Mathf.Min(100f, a.cold + dt * 4.5f); }
            }
            if (mud > 0.25f && !frozen) sp *= 1f - mud * 0.28f;
            if (snowCover > 0.2f) sp *= 0.9f;
            if (a.health < 35f) sp *= 0.78f;
            if (a.cold > 72f) sp *= 0.82f;
            if (a.stamina < 18f) sp *= 0.82f;
            float step = Mathf.Min(d, sp * dt);
            a.x += dx / d * step;
            a.z += dz / d * step;
            Vector3 cw = SimMath.ClampWorld(new Vector3(a.x, 0f, a.z));
            a.x = cw.x; a.z = cw.z;
            a.y = SimMath.GroundHeight(a.x, a.z);
            a.facing = Mathf.Atan2(dx, dz);
            a.walkSpeed = step / Mathf.Max(0.001f, dt);
            a.phase += dt * (3.5f + a.walkSpeed * 2.6f);
            a.moving = true;
        }

        private void ExecuteAction(NeuralAgent a, float dt)
        {
            a.moving = false;
            float speedBase = (1.55f + a.genome.height * 0.45f) * (0.88f + a.health / 600f);
            float speed = speedBase;
            if (a.action == ActionKind.Attack && (a.targetAnimal != null || a.targetAgent != null)) speed = speedBase * 1.15f;
            else if (a.action == ActionKind.Flee) speed = speedBase * 1.42f;

            // validate stale targets
            if (a.targetResource != null && (!a.targetResource.alive || a.targetResource.amount <= 0.03f)) a.targetResource = null;
            if (a.targetAnimal != null && !a.targetAnimal.alive) a.targetAnimal = null;
            if (a.targetAgent != null && (a.targetAgent.dead || a.targetAgent == a)) a.targetAgent = null;
            if (a.targetStructure != null && a.action == ActionKind.Build && a.targetStructure.built) a.targetStructure = null;

            float tx = a.x, tz = a.z;
            bool hasDest = false;
            if (a.targetResource != null) { tx = a.targetResource.x; tz = a.targetResource.z; hasDest = true; }
            else if (a.targetStructure != null) { tx = a.targetStructure.x; tz = a.targetStructure.z; hasDest = true; }
            else if (a.targetAgent != null) { tx = a.targetAgent.x; tz = a.targetAgent.z; hasDest = true; }
            else if (a.targetAnimal != null) { tx = a.targetAnimal.x; tz = a.targetAnimal.z; hasDest = true; }
            else if (a.hasTargetPoint) { tx = a.targetPoint.x; tz = a.targetPoint.y; hasDest = true; }

            if (!hasDest && a.action != ActionKind.Craft)
            {
                Clan c = clanMap[a.clan];
                MoveToward(a, c.center.x + Mathf.Cos(a.id * 1.7f) * 3f, c.center.y + Mathf.Sin(a.id * 1.7f) * 3f, speed * 0.75f, dt);
                a.stamina = Mathf.Min(100f, a.stamina + dt * 3f);
                a.thinkTimer = Mathf.Min(a.thinkTimer, 0.25f);
                return;
            }
            float dx = tx - a.x, dz = tz - a.z;
            float d = Mathf.Sqrt(dx * dx + dz * dz);

            switch (a.action)
            {
                case ActionKind.Forage:
                {
                    float reach = a.targetResource == null && a.targetStructure != null ? 2.7f : 1.25f;
                    if (!hasDest) { a.thinkTimer = Mathf.Min(a.thinkTimer, 0.15f); break; }
                    if (d > reach) { MoveToward(a, tx, tz, speed, dt); a.stamina -= dt * 2.2f; }
                    else
                    {
                        a.facing = Mathf.Atan2(dx, dz);
                        if (a.targetResource != null)
                        {
                            ResourceNode n = a.targetResource;
                            float take = Mathf.Min(n.amount, dt * 0.95f * (0.75f + a.genome.muscle * 0.45f));
                            n.amount -= take;
                            a.food = Mathf.Min(24f, a.food + take * (n.kind == "berry" ? 1.35f : 1.15f));
                            if (n.amount <= 0.03f) { n.alive = false; n.respawn = n.regrow; }
                        }
                        else if (a.targetStructure != null && a.targetStructure.type == "farm")
                        {
                            float bonus = bountyT > 0f ? 1.5f : droughtT > 0f ? 0.5f : 1f;
                            float take = dt * 0.55f * bonus * (seasonIndex == 3 ? 0.35f : 1f);
                            a.food = Mathf.Min(24f, a.food + take);
                        }
                        a.hunger = Mathf.Min(100f, a.hunger + dt * 0.05f);
                        a.AddReward(dt * 0.5f);
                        a.working = 0.4f;
                    }
                    break;
                }
                case ActionKind.Gather:
                {
                    if (a.targetAnimal != null)
                    {
                        if (d > 1.25f) MoveToward(a, tx, tz, speed * 1.12f, dt);
                        else
                        {
                            a.facing = Mathf.Atan2(dx, dz);
                            a.working = 0.4f;
                            if (a.attackCd <= 0f)
                            {
                                a.attackCd = 0.95f;
                                float dmg = 3f + a.genome.muscle * 3f + (!string.IsNullOrEmpty(a.weapon) ? WeaponBonus(a.weapon) * 2f : 0f);
                                DamageAnimal(a.targetAnimal, dmg, a);
                            }
                        }
                    }
                    else if (a.targetResource != null)
                    {
                        if (d > 1.3f) MoveToward(a, tx, tz, speed, dt);
                        else
                        {
                            ResourceNode n = a.targetResource;
                            a.facing = Mathf.Atan2(dx, dz);
                            float rate = (0.62f + a.genome.muscle * 0.5f) * (bountyT > 0f ? 1.3f : 1f) * (knows.Contains("tools") ? 1.15f : 1f);
                            float take = Mathf.Min(n.amount, dt * rate);
                            n.amount -= take;
                            switch (n.kind)
                            {
                                case "tree": a.wood = Mathf.Min(a.maxCarry, a.wood + take * 1.35f); break;
                                case "stone": a.stone = Mathf.Min(a.maxCarry, a.stone + take); break;
                                case "iron": a.iron = Mathf.Min(a.maxCarry, a.iron + take); break;
                                case "clay": a.clay = Mathf.Min(a.maxCarry, a.clay + take); break;
                            }
                            if (n.amount <= 0.03f) { n.alive = false; n.respawn = n.regrow; }
                            a.AddReward(dt * 0.22f);
                            a.working = 0.4f;
                            a.stamina -= dt * 2.5f;
                        }
                    }
                    else if (hasDest)
                    {
                        if (d > 0.8f) MoveToward(a, tx, tz, speed * 0.86f, dt);
                        else a.thinkTimer = Mathf.Min(a.thinkTimer, 0.2f);
                    }
                    else a.thinkTimer = Mathf.Min(a.thinkTimer, 0.2f);
                    break;
                }
                case ActionKind.Build:
                {
                    Structure site = a.targetStructure != null ? a.targetStructure : ActiveSite(a.clan);
                    if (site == null) { a.thinkTimer = Mathf.Min(a.thinkTimer, 0.2f); break; }
                    float sd = SimMath.Dist(a.x, a.z, site.x, site.z);
                    if (sd > 2.7f)
                    {
                        MoveToward(a, site.x, site.z, speed, dt);
                    }
                    else
                    {
                        a.facing = Mathf.Atan2(site.x - a.x, site.z - a.z);
                        a.working = 0.5f;
                        bool deposited = false;
                        StructureInfo si;
                        if (StructureDefs.TryGetValue(site.type, out si))
                        {
                            float[] needs = { si.needWood, si.needStone, si.needIron, si.needClay };
                            for (int m = 0; m < 4; m++)
                            {
                                float remain = needs[m] - site.have[m];
                                if (remain <= 0.001f) continue;
                                float inv = InventoryOf(a, m);
                                if (inv <= 0.01f) continue;
                                float give = Mathf.Min(remain, inv, dt * 2.4f);
                                if (give > 0f) { AddInventory(a, m, -give); site.have[m] += give; deposited = true; }
                            }
                            float total = needs[0] + needs[1] + needs[2] + needs[3];
                            float done = 0f;
                            for (int m = 0; m < 4; m++) done += Mathf.Min(needs[m], site.have[m]);
                            site.progress = total > 0f ? SimMath.Clamp01(done / total) : 1f;
                            if (deposited)
                            {
                                a.stamina -= dt * 4f;
                                site.version++;
                                a.AddReward(dt * 0.65f);
                                if (site.progress >= 0.999f) { CompleteStructure(site); a.AddReward(2.8f); a.thinkTimer = Mathf.Min(a.thinkTimer, 0.25f); }
                            }
                            else
                            {
                                a.thinkTimer = Mathf.Min(a.thinkTimer, 0.3f);
                                a.AddReward(-dt * 0.08f);
                            }
                        }
                    }
                    break;
                }
                case ActionKind.Rest:
                {
                    float reach = a.targetStructure != null ? (a.targetStructure.type == "campfire" ? 2.3f : 2.8f) : 0.6f;
                    if (hasDest && d > reach) MoveToward(a, tx, tz, speed * 0.8f, dt);
                    else
                    {
                        a.working = 0.5f;
                        a.stamina = Mathf.Min(100f, a.stamina + dt * (a.targetStructure != null ? 17f : 9f));
                        a.cold = Mathf.Max(0f, a.cold - dt * 2.2f);
                        if (a.thinkTimer > 0.3f) a.thinkTimer = 0.3f;
                    }
                    break;
                }
                case ActionKind.Socialize:
                {
                    NeuralAgent partner = a.targetAgent;
                    if (partner != null)
                    {
                        if (d > 1.6f) MoveToward(a, partner.x, partner.z, speed * 0.84f, dt);
                        else
                        {
                            a.facing = Mathf.Atan2(dx, dz);
                            a.working = 0.4f;
                            a.AddReward(dt * 0.16f);
                            if (partner.IsAdult && a.IsAdult && partner.female != a.female && a.mateCd <= 0f && partner.mateCd <= 0f && a.food > 1f && partner.food > 1f)
                            {
                                NeuralAgent mother = a.female ? a : partner;
                                NeuralAgent father = a.female ? partner : a;
                                a.mateCd = 20f + rand.NextFloat() * 16f;
                                partner.mateCd = a.mateCd;
                                TryBirth(mother, father);
                            }
                            if (a.thinkTimer > 0.4f) a.thinkTimer = 0.4f;
                        }
                    }
                    else if (hasDest)
                    {
                        if (d > 0.8f) MoveToward(a, tx, tz, speed * 0.84f, dt);
                        else { a.working = 0.25f; a.AddReward(dt * 0.25f); if (a.thinkTimer > 0.25f) a.thinkTimer = 0.25f; }
                    }
                    break;
                }
                case ActionKind.Craft:
                {
                    a.working = 0.45f;
                    a.stamina -= dt * 2.4f;
                    a.actionTimer -= dt;
                    if (a.actionTimer <= 0f)
                    {
                        a.actionTimer = 0.95f + rand.NextFloat() * 0.5f;
                        if (!TryDiscovery(a)) CraftEquipment(a);
                    }
                    break;
                }
                case ActionKind.Attack:
                {
                    if (a.targetAgent != null)
                    {
                        if (d > 1.55f) { MoveToward(a, tx, tz, speed * 1.12f, dt); a.stamina -= dt * 3.2f; }
                        else
                        {
                            a.facing = Mathf.Atan2(dx, dz);
                            a.working = 0.4f;
                            if (a.attackCd <= 0f)
                            {
                                a.attackCd = 1.25f + rand.NextFloat() * 0.35f;
                                a.stamina -= 3.4f;
                                AttackAgent(a, a.targetAgent, 1f);
                            }
                        }
                    }
                    else if (a.targetAnimal != null)
                    {
                        if (d > 1.55f) { MoveToward(a, tx, tz, speed * 1.12f, dt); a.stamina -= dt * 3.2f; }
                        else
                        {
                            a.facing = Mathf.Atan2(dx, dz);
                            a.working = 0.4f;
                            if (a.attackCd <= 0f)
                            {
                                a.attackCd = 1.25f + rand.NextFloat() * 0.35f;
                                float dmg = 3.5f + a.genome.muscle * 3.5f + (!string.IsNullOrEmpty(a.weapon) ? WeaponBonus(a.weapon) * 2f : 0f);
                                DamageAnimal(a.targetAnimal, dmg, a);
                            }
                        }
                    }
                    else if (hasDest)
                    {
                        if (d > 1.2f) MoveToward(a, tx, tz, speed * 1.08f, dt);
                        else { a.thinkTimer = Mathf.Min(a.thinkTimer, 0.25f); a.AddReward(-0.05f); }
                    }
                    else a.thinkTimer = Mathf.Min(a.thinkTimer, 0.2f);
                    break;
                }
                case ActionKind.Flee:
                {
                    if (hasDest && d > 0.7f) { MoveToward(a, tx, tz, speed * 1.35f, dt); a.stamina -= dt * 4.2f; }
                    else a.thinkTimer = Mathf.Min(a.thinkTimer, 0.25f);
                    break;
                }
                default:
                    a.thinkTimer = Mathf.Min(a.thinkTimer, 0.2f);
                    break;
            }
            a.stamina = Mathf.Clamp(a.stamina, 0f, 100f);
        }

        private static float InventoryOf(NeuralAgent a, int idx)
        {
            switch (idx) { case 0: return a.wood; case 1: return a.stone; case 2: return a.iron; default: return a.clay; }
        }

        private static void AddInventory(NeuralAgent a, int idx, float v)
        {
            switch (idx)
            {
                case 0: a.wood = Mathf.Max(0f, a.wood + v); break;
                case 1: a.stone = Mathf.Max(0f, a.stone + v); break;
                case 2: a.iron = Mathf.Max(0f, a.iron + v); break;
                default: a.clay = Mathf.Max(0f, a.clay + v); break;
            }
        }

        private static float WeaponBonus(string w)
        {
            switch (w) { case "club": return 1.18f; case "axe": return 1.55f; case "spear": return 1.7f; case "sword": return 2.35f; case "bow": return 1.5f; default: return 1f; }
        }

        // ------------------------------------------------------------------
        // Tech discovery & crafting
        // ------------------------------------------------------------------
        public TechDef GetTech(string id)
        {
            for (int i = 0; i < TechDefs.Count; i++) if (TechDefs[i].id == id) return TechDefs[i];
            return null;
        }

        private TechDef NextUnknownTech()
        {
            for (int i = 0; i < TechOrder.Length; i++)
            {
                if (knows.Contains(TechOrder[i])) continue;
                TechDef t = GetTech(TechOrder[i]);
                if (t == null) continue;
                bool ok = true;
                for (int r = 0; r < t.requires.Length; r++) if (!knows.Contains(t.requires[r])) { ok = false; break; }
                if (ok) return t;
            }
            return null;
        }

        private bool HasMatsForTech(NeuralAgent a, TechDef t)
        {
            return a.wood >= t.needWood && a.stone >= t.needStone && a.iron >= t.needIron && a.clay >= t.needClay && a.hide >= t.needHide;
        }

        private bool TechContextOk(NeuralAgent a, TechDef t)
        {
            switch (t.context)
            {
                case "fire": return NearWarmStructure(a, 7f);
                case "kiln": return NearestStructure(a, 1, 8f) != null;
                case "river": return Mathf.Abs(a.x - SimMath.RiverX(a.z)) < 22f;
                case "stone": return NearestRune(a, 8f) != null;
                case "social": return NearestClanmate(a, 6f, false, 0f, 100f) != null && NearestStructure(a, 2, 9f) != null;
                default: return true;
            }
        }

        private bool TryDiscovery(NeuralAgent a)
        {
            for (int i = 0; i < TechOrder.Length; i++)
            {
                string id = TechOrder[i];
                if (knows.Contains(id)) continue;
                TechDef t = GetTech(id);
                if (t == null) continue;
                bool reqOk = true;
                for (int r = 0; r < t.requires.Length; r++) if (!knows.Contains(t.requires[r])) { reqOk = false; break; }
                if (!reqOk) continue;
                if (!HasMatsForTech(a, t)) continue;
                if (!TechContextOk(a, t)) continue;
                float baseChance = t.context == "any" ? 0.34f : 0.28f;
                float chance = baseChance * (0.55f + a.genome.curiosity * 0.95f);
                if (rand.NextFloat() > chance) continue;
                a.wood -= t.needWood; a.stone -= t.needStone; a.iron -= t.needIron; a.clay -= t.needClay; a.hide -= t.needHide;
                knows.Add(id);
                RecomputeEra();
                Log(t.title, a.name + " of the " + (clanMap.ContainsKey(a.clan) ? clanMap[a.clan].name : "valley") + " discovers " + t.name + ". " + t.text, t.id, true);
                a.AddReward(t.reward);
                a.actionTimer = 0.6f;
                return true;
            }
            return false;
        }

        private bool CraftEquipment(NeuralAgent a)
        {
            bool made = false;
            if (knows.Contains("forging") && a.iron >= 2f && a.wood >= 1f && (string.IsNullOrEmpty(a.weapon) || WeaponBonus(a.weapon) < WeaponBonus("sword")))
            {
                a.iron -= 2f; a.wood -= 1f; a.weapon = "sword"; made = true;
                if (First("first_blade")) Log("First Iron Blade Forged", a.name + " hammers a red ingot into the first iron blade of the valley.", "iron", true);
                a.AddReward(22f);
            }
            else if (knows.Contains("forging") && a.iron >= 2f && a.armor < 1f)
            {
                a.iron -= 2f; a.armor = 1f; made = true; a.AddReward(10f);
            }
            else if (knows.Contains("tools") && a.wood >= 1f && a.stone >= 1f)
            {
                string[] choices = { "axe", "spear", "club" };
                string want = choices[rand.RangeInt(0, choices.Length)];
                if (string.IsNullOrEmpty(a.weapon) || WeaponBonus(want) > WeaponBonus(a.weapon))
                {
                    a.wood -= 1f; a.stone -= 1f; a.weapon = want; made = true; a.AddReward(4f);
                }
            }
            if (knows.Contains("hunting") && a.hide >= 1f && !a.cloak)
            {
                a.hide -= 1f; a.cloak = true; made = true; a.AddReward(6f);
            }
            if (made) a.actionTimer = 0.2f;
            return made;
        }

        // ------------------------------------------------------------------
        // Combat & death
        // ------------------------------------------------------------------
        private void AttackAgent(NeuralAgent a, NeuralAgent b, float scale = 1f)
        {
            if (b == null || b.dead || a == null || a.dead) return;
            if (IsTruceOfYears() && a.clan != b.clan && a.clan != "outlaw" && b.clan != "outlaw") return;
            float w = WeaponBonus(a.weapon);
            float baseDmg = 3.4f * (0.7f + a.genome.muscle * 0.75f) * (0.7f + a.genome.height * 0.4f);
            float dmg = baseDmg * w;
            if (b.age < 16f) dmg *= 0.55f;
            if (b.armor > 0f) dmg *= 0.68f;
            if (b.cloak) dmg *= 0.92f;
            if (a.copingTrait == CopingTrait.Berserk) dmg *= 1.2f;
            dmg *= scale;
            b.health -= dmg;
            b.fear = Mathf.Min(100f, b.fear + 22f + dmg * 0.6f);
            if (b.health < 55f && b.action != ActionKind.Flee) { b.fear = Mathf.Max(b.fear, 80f); b.thinkTimer = Mathf.Min(b.thinkTimer, 0.12f); }
            b.scars += 1;
            b.hunger = Mathf.Min(100f, b.hunger + 1f);
            b.brain.Reinforce(-1.6f);
            a.dominance = Mathf.Min(100f, a.dominance + 0.6f);
            a.working = 0.42f;
            a.AddReward(0.7f);
            if (a.clan != b.clan && a.clan != "outlaw" && b.clan != "outlaw" && !IsTruceOfYears())
            {
                string key = FeudKey(a.clan, b.clan);
                if (!feuds.Contains(key)) SetFeud(a.clan, b.clan, true, true);
            }
            if (b.health <= 0f) KillAgent(b, "slain", a);
        }

        private void DamageAnimal(Animal an, float dmg, NeuralAgent attacker)
        {
            if (an == null || !an.alive) return;
            an.health -= dmg;
            attacker.working = 0.4f;
            if (an.health <= 0f)
            {
                an.alive = false;
                an.respawn = 26f + rand.NextFloat() * 25f;
                attacker.food = Mathf.Min(24f, attacker.food + (an.kind == "ox" ? 7f : 4f) + rand.NextFloat() * 2f);
                attacker.hide += an.hide;
                attacker.AddReward(2.6f);
                if (First("first_hunt")) Log("First Blood on the Snow", attacker.name + " brings down a wild beast with bare hands and stone. Meat and hide are shared; the hunters learn.", "hunt", true);
            }
            else attacker.AddReward(0.35f);
        }

        private void KillAgent(NeuralAgent a, string cause, NeuralAgent killer)
        {
            if (a.dead) return;
            a.dead = true;
            a.deathCause = cause;
            a.health = 0f;
            a.action = ActionKind.Dead;
            a.moving = false;
            a.working = 0f;
            if (a.warbandId > 0)
            {
                Warband wb = null;
                for (int i = 0; i < warbands.Count; i++) if (warbands[i].id == a.warbandId) { wb = warbands[i]; break; }
                if (wb != null) wb.casualties++;
                a.warbandId = 0;
            }
            if (a.isGuard) a.isGuard = false;
            if (killer != null && !killer.dead)
            {
                killer.kills++;
                killer.dominance = Mathf.Min(100f, killer.dominance + 5f);
                killer.brain.Reinforce(6f);
                killer.food = Mathf.Min(24f, killer.food + a.food * 0.6f);
                a.food *= 0.4f;
                if (First("first_kill")) Log("The First Blood Feud", killer.name + " kills " + a.name + " of the " + (clanMap.ContainsKey(a.clan) ? clanMap[a.clan].name : "valley") + ". The valley learns that one hand can end another.", "war", true);
                Clan deadClan = clanMap.ContainsKey(a.clan) ? clanMap[a.clan] : null;
                if (deadClan != null && deadClan.leaderId == a.id)
                    Log("A Chief Falls", a.name + ", Chief of the " + deadClan.name + ", is slain by " + killer.name + ". The clan looks to the heir.", "war", true);
            }
            if (cause == "hunger" && time - lastDeathLog > 7f)
            {
                lastDeathLog = time;
                Log("The Belly Wins", a.name + " starves. Another mouth is gone, and another lesson about the harvest is written in the mud.", "death", false);
            }
            Clan clan = clanMap.ContainsKey(a.clan) ? clanMap[a.clan] : null;
            if (clan != null && clan.leaderId == a.id)
            {
                NeuralAgent next = PickHoldingLord(clan, null);
                if (next != null)
                {
                    a.isLeader = false;
                    next.isLeader = true;
                    clan.leaderId = next.id;
                    Log("A New Chief", next.name + " is raised as Chief of the " + clan.name + ". The clan closes ranks around the new banner.", "succession", true);
                }
            }
            if (a.royalTroop)
            {
                Log("A Crown Soldier Falls", a.name + ", " + (a.unitType ?? "soldier") + " of the Crown, falls in the valley.", "war", false);
            }
            if (First("first_death")) Log("The First Grave", a.name + " of the " + (clanMap.ContainsKey(a.clan) ? clanMap[a.clan].name : "clanless") + " dies (" + cause + "). The clan lays stones over the body and learns to mourn.", "death", true);
        }
    }
}
