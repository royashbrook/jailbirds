# jail growth and a place worth growing

implementation contract for #6, #23, #34, #36 and #45. original baseline:
0.1.121/source64a0128. current accepted release: 0.1.155/source2c6a3e9.
this is the current sequence, not a claim that unshipped features exist.
exact-head review and release checks apply to every slice.

## direction and what is already done

build a friendly, working jail diorama: do a job, hire help, improve the room,
then open a genuinely new place. keep the peg people, original low-poly art,
hands-on movement, both orientations and adjustable camera. no ads, premium
currency, paid rescue, deleted residents or progress resets.

the named map, per-jail saves, current-only reset, rubble cell reveals,
collector, extra escort guards, hygiene/unrest, stamp, sound and feedback are
already shipped. hospital care, riots, the incident guard, environment art
and tall wall cutaways are also shipped. they are not future deliverables.
pine hill and desert rock still share a footprint. room tiers and genuinely
distinct new layouts remain ahead.

## delivery split and order

| slice | deliverable | can start | release condition |
|---|---|---|---|
| A1 | walls, caps, frames, ground, trees and fence | now, on current footprint | saves and geometry unchanged, phone views/readability pass |
| C1 | one incident model, riot warning, manual calming and free home recovery | alongside A1, engine/types/tests first | recovery works without any purchased facility |
| C2 | care annex, two/four treatment beds and care visuals | after C1's transitions are proven | paid care is faster, never required |
| G1 | one incident-response guard | after C1/C2 | player and guard share one hold, never double rewards |
| A2 | taller camera-aware wall cutaways and working bars | after A1 | no visual barrier across an open collision path |
| P1 | goal card, room tiers, staff training and measured cash pacing | after core care loop | maxed old saves have useful new targets |
| M3 | snowy peak: a new top-entry layout and activity | after layout fixtures | real playable content before selling its unlock |

keep these separate reviews. no feature branch that combines every system.
new content uses the current engine/data model, not a second simulation or
a renderer-owned progress ledger. care moves ahead of the wider room catalogue
because riot recovery must exist before escalation is enabled.

## C1: incidents and recovery

1. `World.alert` remains the only incident authority. distinguish squabble
   from riot and warning from active state there. use the existing `fightIn`
   clock for scheduling, not a second event scheduler. preserve old
   alerts as squabbles when their new fields are absent.
2. riots start at rank3 or higher when an incident is due and at least3
   eligible residents in one block have unrest>=0.6. a block means its member
   houses, not one two-bed cell: membership is containment of the house room
   inside the block rectangle. select at most4 residents, stable id order.
   exclude followers, people in service/care/release, done residents and anyone
   already claimed. no participant can be claimed by two jobs.
3. warning lasts5 simulation seconds. reserve ids in the one alert, revalidate
   before activation, and cancel without a reward if fewer than3 remain
   eligible, including the unrest threshold. cleaning that lowers unrest can
   prevent activation; that is intended. ordinary services continue for
   unreserved residents. pause, hidden state and inactive jails
   do not advance warning, unrest, recovery or cooldown.
4. current block rendezvous is (360,210), with small separated standing spots
   along that clear corridor. people walk there on existing routes, never
   teleport out of beds or through walls. gathering starts during warning, but
   no calming hold accrues until activation. once active the player can
   intervene while people are still arriving. the alert marker points to this
   reachable anchor.
5. being within40 of the anchor calms an active riot in3 contiguous simulation
   seconds; movement within that radius does not reset it. reset the hold when
   no valid responder is present. no response
   deadline removes residents, drains money or blocks unrelated intake/release.
   after resolution reset `fightIn` with the ordinary squabble reset. also set
   a30-second riot-eligibility floor that counts down at1 simulation second per
   second, unaffected by the upset multiplier. this is a veto on riot selection,
   not another scheduler: a due incident during the floor may still be a
   squabble. a squabble keeps its minimum of4 at home, its normal/upset burn
   rates and its reset. a riot crowd of3 has its own minimum, so the one shared
   `fightIn` clock can run with only those3 at home. time it has run stays run:
   when the crowd calms it holds, never rewinds or resets, and a later fourth
   resident continues from there. a due clock gives one incident, then the
   ordinary reset.
6. reward is the existing6 floor coins at the anchor, once per resolved
   incident, not a direct wallet credit. remove the alert
   in the same simulation transition as reward/settled count. warning
   cancellation pays nothing. restore never resolves/rewards an event itself.
7. after a riot one remaining participant, lowest id, gets a comic bump. retain
   home, bed slot, served progress and identity. others return home on routes.
   clamp unrest down to at most0.3, never increase a calmer resident to0.3.
8. use one bounded recovery-work value, initially20 and zero when healthy.
   at home it falls by1 per simulation second, so recovery is always free.
   no health bar or continuously decaying medical need.
   a locked, absent or full hospital cannot suspend home recovery from a bump.
   sickness (#68) is the one thing that does not rest off: once a care bed is
   open, someone well at home may get a tummy ache, cold or stubbed toe, never
   more at once than there are open beds. they stay in bed, drop no money and
   get sadder until led to the nurse. nobody dies or is lost, and with no care
   bed open nobody gets sick, so a player can never be stuck on it.
9. while resting or being treated, ordinary need decay pauses and served time
   continues once per step. preserve its prior value. a bumped resident is not
   eligible for incidents or release until recovered. a done resident restored
   in care can finish recovery and then follow the ordinary one-time release.
10. default missing recovery fields to healthy on old saves. retain a valid
    active warning/riot, its remaining time/hold and valid participants.
    cancelling an invalid claim must release its actors safely, without reward
    or deleting their home. no stale target on another map world.

these are starting tuning values, not measured balance results. first release
must include manual calming and recovery together. do not ship a riot whose
only escape is an unimplemented or unaffordable room.

## C2: care annex, concrete footprint

the footprint is a preparation slice, not a separately releasable purchase.
release it only with working treatment, reservations, recovery and care art.
the initial two beds and the upgrade must do their advertised jobs before
either purchase is deployed.

append to the east of each existing jail. preserve all existing room, station,
seat, pad, boost, safe, mess and actor coordinates and ids. world becomes960x900.
the existing house capacity stays4..16; treatment beds never count as home beds.

| item | definition |
|---|---|
| room/station id | `hospital`, look `care` |
| room rectangle | x760, y310, width180, height210 |
| entrance | west wall, gap starts70 down, width60, midpoint(760,410); and since #70 a north door, gap starts50 along, width80, midpoint(850,310) |
| delivery zone | x770, y375, width160, height70 |
| initial treatment seats | (805,355), (895,355) |
| extra treatment seats | (805,470), (895,470) |
| `hospital` pad | (850,560), rank3, after `cell4`, base cost80 |
| `carebeds` pad | same point, after `hospital`, rank5, base cost100 |
| `riotguard` pad | (850,625), after `hospital`, rank5, base cost150 |

retain the existing per-jail cost multiplier. only the next unbought member
appears on the care purchase point. beds3/4 require `carebeds`; the room and
first two require `hospital`. a new locked annex can reuse the bounded rubble
reveal. tests must distinguish the original six cell rooms from the new annex,
not silently weaken their identity or purchase checks.

reuse facility seat reservation and go/use/back routing. `care` is a service
request from the recovery value, not another entry in the ordinary need-decay
table. treatment removes recovery work at2.5 per simulation second: a full
case takes up to8 seconds instead of20 at home. partial progress survives a
transfer or reload. keep the original home bed reserved while the person is
away. helpers/player revalidate and reserve a free treatment seat before
leaving home. absent/full/locked care means remain/rest at home. losing a
valid reservation sends the person home safely, never into an endless queue.

the new width increases the current outbound bus travel by240/180=1.33 seconds.
that is an explicit consequence to measure in this content slice, not an
unrecorded income nerf or a reason to reset an old bus state. preserve existing
ride.x/t/state on restore. no unrelated price, pay or coin-frequency change.

care look: mint/cream bedding, ice pack, small original medical cabinet and
clear rest silhouette. no blood, guns, realistic injury or punitive isolation.
art must show the room's two/four actual seats and occupied reservations.

## #70: the gym, the nurse's round, a wider way and the guards' ring

four asks from the player, one release. starting values, not measured balance,
except where economy.md says otherwise.

### a wider way to the nurse

every way to the nurse used to squeeze through a40-wide corridor (34 clear of
the walls), under the cells or between the showers and release, and a line of
people had to file through it. four changes, both jails:

| change | where |
|---|---|
| block east door | east wall, gap starts140 down, width100 (y160..260) |
| nurse north door | north wall, gap starts50 along, width80 (x810..890) |
| intake east door | east wall, gap starts110 down, width80 (y670..750) |
| showers 20 shorter | rect h330 to h310, zone the same; seats and messes do not move |

the cells now open straight onto the yard east of the block, and the nurse's
north door faces it. the narrowest place on the widest way, measured over the
real player walls on a2-unit grid (`tests/nurse-way.test.mjs`): from the cells
74, from intake54, the clear width of an ordinary60 door. main measured34 on
both. the old corridors stay; a quicker way past them is open, not forced.
the care cabinet moved to the south wall and the nurse's spot to (850,488), so
nothing stands in the north door's way. no save field moves; a path saved
across the new showers wall is walked once as it was.

### the gym

a new room bought on a pad, rubble until then, in the yard north of the nurse
(x780..940, y20..210, door south x800..870). both jails use the same footprint
and the jail's price scale.

| pad | base cost | rank | after | effect |
|---|---:|---:|---|---|
| gym | 70 | 3 | none | room, first row: treadmill, barbell, bag |
| gymkit | 90 | 4 | gym | second row of the same three |
| gymfast | 100 | 5 | gym | workout 4s to 3s |
| gymfast2 | 180 | 7 | gymfast | workout 2s |

`workout` is a new need: decay120, start0.8, seen to by the resident alone
(no escort, no hint), with a dumbbell bubble at home and on the way. a need
whose every seat is shut never runs down: until the gym is bought it rests at
a level of each resident's own between0.6 and1 (by id), so nobody wants it,
and they do not all want it the moment it opens. a done resident waits for release
instead of going. time served goes on while walking there and working out.
each workout pays2 into a pile by the door (915,238) that the player or the
collector picks up, and takes0.25 off the resident's unrest. no mess.

the gym is laid over yard that was open floor. an old save made standing there
would open inside a room that is shut, so restore moves anyone saved inside a
shut room, or in a wall, somewhere open: the player to the start, staff to
their home spot, a resident back to its own bed. all they carry is kept.

### the nurse's round

the nurse is a world field (`nurse`: where, who, seconds in), not an agent. she
walks (80 units/s, inside her office, no route) to the bedside of whoever has
lain in their bed longest (the lower id on a tie), treats for1.2s, and goes back to her spot.
the treatment is by what they have: a shot for a cold, medicine for a tummy
ache, a bandage for a toe, an ice pack for a bump. the patient says so (a
word over the bed), then sits up with a twinkle. recovery still comes off at
2.5 a second in the bed, but the last1 of it waits for her, so nobody walks out
untreated. one patient is seen within about3s, long before that floor; four
at once are seen in turn. no health bar, nothing scary. old saves get her at
her spot, and so does a saved position outside her office; a reload keeps who
was treated and starts any treatment over.

### the guards' ring

hired guards pick people up the way the player does: standing still while the
same ring fills for0.6s, one at a time, each guard with its own hold. a guard
with room in its line stays for everyone in reach at that door, as it used to
take them all at once. two holds on one person: the first to fill wins, the
other ends that step. holds never survive a reload.

## G1: incident automation

one new helper kind, one purchase. helmet, shield and whistle. it calms both
squabbles and riots, does not escort, collect money or create a second alert.
covering ordinary squabbles as well as riots is deliberate: automation must
remove routine incident chores, not leave the smaller version manual forever.
use the existing idle grid and verify the additional helper fits.

player and guard contribute an OR condition to one incident hold, at most one
DT per step. both together cannot halve the intended hold. the guard must
actually walk into range. revalidate targets after cancellation, resolution,
travel and restore. no duplicate guard spawn/reward, no paid prerequisite
for manual resolution, no endlessly recurring job after a cleared incident.

## A1/A2: a coherent visual rebuild

1. keep the liked peg cast and its independent motions. do not restart the
   character redesign. environment uses warm concrete/salmon wall accents,
   lighter caps, grey service floors, mint care and green outside ground.
   night palette needs readable separation, not translucent controls on black.
2. A1: thicker-looking low walls, cap bands, door frames, layered floor edges,
   original grass/tree/fence silhouettes and gate posts. retain collision and
   coordinates. keep decoration outside routes, price pads, care slots and
   camera-critical silhouettes. no borrowed store art or new image downloads.
3. A2: tall back walls and camera-facing cutaways use a separate wall batch,
   never transparency on the shared props/people material. heads and current
   task remain readable at tilt15/zoom3 and reversed views. bars follow actual
   doorway openness; they cannot draw shut across an open route. no new lock
   mechanic, path wait or collision rule hidden in a visual animation.
4. service details arrive with their working feature: beds/mattresses/shelves,
   kitchen equipment, wet-room fittings, medical cabinet, guard equipment.
   prefer a coherent room over unrelated decorative clutter.
5. retain shared geometry, bounded instances and deterministic decoration
   independent of world RNG. measure calls/triangles/resources before/after,
   repeat theme/purchase/travel cycles, and inspect moving journeys. a desktop
   still is not a physical-device performance result.

## P1/M3: keep meaningful targets after automation

next-goal card shows an actual available purchase, its cost and effect, or the
next rank/content milestone. no promise that endless rank unlocks missing rooms.
add visible three-stage cell, kitchen/canteen and shower improvements plus
staff speed/carry training. each tier changes a specific measured capability,
not just a cosmetic multiplier. preserve earned money and current purchases.
measure an existing maxed save and a fresh run before changing income pacing.
do not halve all earnings as part of an art patch.

do not move old pine hill/desert rock residents into a redesigned layout.
make snowy peak the first genuinely new top-entry site: bus/gate/scanner/desk
flow downward, service branches off a clear spine, separate release route,
and a working activity with its own visible production. its complete layout
and route fixture are a separate content review, not implied by this contract.
keep it unsold/coming later until that content and its unlock are playable.

remaining feature queue, in order: work/mine loop; phone/recreation; visiting
room; earned capacity/outfit/VIP variety; bounded return earnings. each needs
its own useful action, feedback and automation before becoming mandatory.
no new ordinary need drains on an old save before its service is available.
closed map worlds are not silently simulated. any away-income popup needs a
specified cap and idempotent accounting first. laundry/library/utilities stay
optional, not assumed requirements for parity.

### P1.1: next-goal card

1. `goal(w, l)` in sim.ts, next to `hint()`: pure, deterministic, never mutates
   the world or the level. nothing is saved; it is worked out again when asked.
   engine words only, no jail words.
2. pad goal: among pads that are `padVisible` (not bought, any `after` already
   bought) and whose rank is at most the current rank, the one with the least
   money left to pay, `cost - paid`. a tie goes to content order. it gives
   `{ kind: "pad", id, label, cost, paid }` with the honest total cost and what
   is paid so far. so at rank 3 with line1 bought, line2 paid 34 of 35 beats an
   unbought cell3 at 8: 1 left against 8.
3. rank goal, only when there is no pad goal: among visible pads above the
   current rank, the lowest such rank R. it gives `{ kind: "rank", rank: R, id,
   label }` for one real pad at R, the first in content order. it never makes up
   rank+1 when no pad needs it: at rank 2 with the next real pad at 5, it says 5.
   a pad behind an unbought `after` is not visible and does not count.
4. otherwise null: no real content left, whatever the rank.
5. on screen: one compact row in the hud under the stats. a pad goal shows its
   label, a small paid/cost and a thin bar like the rank bar. a rank goal reads
   "level R: label". during an alert, and when the goal is null, the row is
   hidden but keeps its height, so the jail never jumps between states. it
   costs the canvas about 20px; that is accepted. the action tip stays as it
   is. no new nav, tap target or camera change.
6. no change to prices, earnings, money rate, capacity, helper speeds or any
   content data.

## P1.2: useful room stages, then staff training

room stages shipped in0.1.175. staff training remains a separate capability/
walk-bound review and release, after P1.1's goal card and the room stages.
the controlled baseline and its
limits live in [economy.md](economy.md). existing
income, prices, needs, home capacity and layouts stay intact. three stages
means the existing room plus two real upgrades, not three paid reskins.

| target | current stage | stage2 | stage3 |
|---|---|---|---|
| each existing two-bed cell | home stay progress1x |1.15x while actually home |1.30x while actually home |
| kitchen | tray fill every0.30s |0.24s |0.18s |
| canteen, both tables | meal use1.50s |1.20s |0.90s |
| showers, all open seats | use2.50s |2.00s |1.50s |
| hired staff walking |85 units/s |100 units/s |115 units/s |
| cook tray stack |4 |5 |6 |

times are nominal settings, measured with fixed-step rounding when
implemented. these are capability choices, not measured economic gains.
faster seat turnover may change the realised number of visits and messes
even though need decay and mess probabilities stay fixed. measure it rather
than promising unchanged mess counts per minute.
cell upgrades improve future served progress only. they do not rewrite the
already served value, the75-unit target, ordinary needs or recovery work.
both healthy and bumped residents progress at the improved rate while home.
care keeps its existing recovery speed and served rate. walking/following
does not gain served time. no new bed slots in the old small cell footprint.
staff walking applies to all six hired kinds, not the warden or residents.
escort follower speed uses the same improved leader speed. carry training
affects the cook, not the player's stack or a collector's cash capacity.
Kitchen fill-time improvements apply to both the player and the hired cook
at the same stove. They do not change either one's carrying capacity.

starting prices and gates for review, not a payback-duration claim:

| purchase chain | stage2 / stage3 base cost | rank | prerequisite for stage2 |
|---|---:|---|---|
| each cell |40 /80 |4 /7 | its existing cell unlock, if any |
| kitchen |100 /180 |4 /7 | cook hired |
| canteen |100 /180 |4 /7 | second table bought |
| showers |100 /180 |4 /7 | third shower bought |
| staff walking |120 /220 |5 /8 | first escort hired |
| cook carry |120 /220 |5 /8 | cook hired |

stage3 always follows its own stage2. retain the existing per-jail cost
multiplier.26 purchases cost2480 in pine hill and4960 in desert rock.
the baseline's stationary safe balance is not a measured time to earn that
amount. do not lower old earnings to stretch the catalogue. old rank6 worlds
get useful stage2 targets immediately and actual future stage3 gates. a new
player cannot buy an upgrade for a locked/unavailable service.

derive effects from the existing bought ids and content values. do not save
a second tier ledger or derived rates. no retroactive bill, money reset,
resident/bed relocation or progress re-scaling. old fields retain their
meaning. unbought upgrades retain the released capability exactly.

payment centres, reusing each centre for its own two-stage chain:

- cells0..7: x67,151,235,304,416,487,571,655 at y249. the middle two shift
  aside from the riot anchor; the row also clears every house's squabble reach.
- kitchen(370,490), canteen(240,540), showers(735,560).
- staff walking(850,700), cook carry(850,765).

geometry probe on the unchanged0.1.155 walls: both jails, each13 centres,
actual movement from the start, body-radius wall checks on every step.
reproduce with `node --experimental-strip-types scripts/measure-tier-footprints.mjs`.
all26 reached. authored room and staff payment radii do not overlap each other, any old
payment radius, existing station work circles/service rectangles or the
manual incident radius. this is an all-open geometry projection, not a
purchase test or native phone view. room centres are read from the real
content. The original projection
checked house work circles but missed their larger squabble calming reach.
All16 house/jail combinations now have real active-squabble no-payment tests.
the current payment radius is24 and calming reach40. each of the two
middle cell centres is sqrt(56^2+39^2)=68.242 units from the anchor,
4.242 beyond the sum64. Unshifted cells are65 from their own house point,
1 beyond that sum. pin no payment at the closest calming points
through real steps, so enlarging the payment radius cannot quietly erase
that margin. the room release authors11 centres/22 purchases. the other
two centres/four purchases are authored in the separate staff-training candidate.

art stays inside existing footprints: cell mattress/frame/pillow stages,
stove/worktop/hood stages, tablecloth/seat/backrest stages, shower fittings
and screens. keep silhouettes, access and occupied-seat poses readable.
training purchases need a small visible training marker, not an invented
room or obstruction. measure actual calls, triangles and resources after
authoring. test camera extremes and both orientations in both engines.
the occupied-bed pass also found that existing home sleepers faced away
from their pillow and hung beyond the mattress. correct that display
transform for home sleep as a separate renderer delta. care alignment
stays intact. simulation seats, paths, headings, served/recovery values
and world coordinates do not move. awake residents keep their ordinary
standing/walking transform.

delivery: room effects + their working art first, staff training separately
if the review gets broad. before runtime edits, agree the minimal engine/
types hunk with the P1.1 owner. exact-head review, old-capture restore,
one paid purchase per chain and real timer/travel/stack probes precede
release. price labels must say the real effect and stay readable. measure
fresh and maxed active-service profiles too before claiming a faster economy.

### staff-training candidate

the four new pad unlocks carry helperSpeed100/115 or helperCarry5/6. the engine
derives the last bought value from content, with released85/4 fallbacks. no
new world/save field stores a tier or a derived rate. walking applies to all
six hired kinds and the escort's following line. actual fixed-step travel is
tested for each kind, including the clerk and collector. carry affects only
the hired cook's stove fill limit and its decision to leave with a full stack.
the player's speed, line and stack, unescorted residents, collector cash,
ordinary need settings, configured income rewards and service timers stay unchanged.

the two existing-footprint floor markers show one/two/three pace chevrons and
the cook's actual four/five/six trays. they reuse the scene's batched boxes
and colours, add no collision geometry, and persist after the price pads are
bought. goal labels state the capability, with dedicated narrow-phone checks
under the served CSP. no measured payback or faster-economy claim is made.

## acceptance and save gates

- C1: first warning, cancellation/revalidation, active riot, manual hold at
  every unlock stage, one reward and recovery with no/locked/full hospital.
- C2: initial2/upgrade4 seats, real resident arrival/use/home, simultaneous
  reservations, partial treatment, full fallback, done-in-care and preserved
  home/served value. both jails and current-only reset/travel/reload.
- G1: actual response journey, player+guard in range, interrupted hold,
  cancellation, restore, exactly one purchased responder and unchanged escorts.
- captured old saves: full purchases, partial payments, occupied rooms,
  two/three escorts, collector bag/safe, dirt, active fairy/mount and stamped
  departures. preserve all value and waypoints through repeated restores.
- route probes include collision, not just a returned endpoint: the router
  can fall back to a direct target when no grid path exists. inspect medical
  routes, old services and gate/release flow as actors actually walk them.
- real phone-sized portrait/landscape contexts, both engines, low/high tilt,
  zoom extremes, reduced motion, hidden/menu freeze and update acceptance.
  say explicitly which checks were emulated and which used a physical device.
- regressions must fail the relevant mutant. intermediate payment states are
  held by fixture resources, not sampled hopefully. transient presentations
  are observed on their own frame clock, not a later wall-time read.
- exact reviewed head, hosted green, built-output notices/leak check and
  independent production identity/byte/journey receipt before close-out.

## references and limits

[Prison Life's developer listing](https://play.google.com/store/apps/details?id=io.supercent.prison)
confirms the rooms/staff/upgrade family. [Codigames' own guidance](https://codigames.helpshift.com/hc/en/6-prison-empire-tycoon/faq/418-tips-to-succeed-at-your-prisons/?l=en)
is a secondary reference for distinct cell/service improvements. these inform
the genre direction, not our exact layouts, prices or recovery rules above.
the contract is an original design. its tuning still needs measured play.

## #70 part 2: a collector that banks, more to buy, sound at start

### the collector banks

her words: "i want to hire someone that collects the money for me and it just
gos in my bank thing that holds my money". the bank is the money count up
top. a hired collector walks to the most money waiting that no other collector
is going for (the nearer of two the same): a desk's or the gym's pile of at
least 6, the coins in front of a cell, or a loose heap such as a squabble's
reward, of at least 3. it takes a heap whole, so it never leaves part of one,
and the money goes straight into the player's money. the screen flies a bill
from the collector up to the count, which counts it in as it lands (with less
motion it goes straight in). no pickup sound, no +n over the warden: that is
the player's own. the player still comes first: a pile or coin both reach in
one step is hers.

there is no safe. an older save's safe pile and any collector's bag go into
the money as it opens, once: the safe pile and the bag are gone in the same
snapshot, so a reload never doubles them. `banked` on a collector counts what
it has put in, for the screen; nothing else is saved.

### the later pads

each a real thing in the jail, on its pad or by it. nothing walls anything off.

| pad | pine / desert | level | where | after | what |
|---|---:|---:|---|---|---|
| collector2 | 250 /500 | 9 | (420,490) | collector | another collector |
| flowers | 300 /600 | 10 | (40,292) | | flower beds along the cells' south wall |
| bus2 | 450 /900 | 12 | (220,795) | | faster bus: every 2.5s at 240, blue |
| posters | 600 /1200 | 14 | (40,292) | flowers | a poster in every open cell |
| hoop | 800 /1600 | 16 | (740,135) | gymfast2 | a basketball hoop by the east fence |
| lights | 1000 /2000 | 18 | (240,540) | canteen3 | coloured lights round the canteen |
| fountain | 1200 /2400 | 20 | (918,650) | | a fountain, where its pad was |
| ducks | 1450 /2900 | 22 | (735,560) | wash3 | a rubber duck in each open shower |
| teddies | 1700 /3400 | 24 | (850,560) | carebeds | a teddy on each open care bed |
| goldkit | 2400 /4800 | 28 | (740,70) | gymkit | the gym's kit in gold |
| bunting | 3000 /6000 | 32 | (40,292) | posters | flags over the corridor |
| bus3 | 3900 /7800 | 36 | (220,795) | bus2 | fastest bus: every 1.5s at 300, pink and gold |
| oven | 4800 /9600 | 40 | (370,490) | kitchen3 | a pizza oven in the kitchen |
| statue | 6900 /13800 | 48 | (918,760) | | a gold statue of the warden, where its pad was |
| balloon | 8100 /16200 | 52 | (918,560) | | a hot air balloon beyond the north fence |
| rainbow | 10000 /20000 | 60 | (740,135) | hoop | a rainbow beyond the north fence |

no two standing areas on offer at once meet; a pad on another's spot comes
after it. the balloon and the rainbow stand beyond the north fence and are
drawn only while the camera is south of them, so a turned view never has them
between it and the jail. old saves get all of these on offer, nothing given.
