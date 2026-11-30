# economy baseline before room tiers

for the progression changes in #6. these are controlled, deterministic engine
profiles, not human playtests, physical-phone timings or user-provided saves.
no income, price or service parameter was changed for this measurement.

baseline: 0.1.155, source `2c6a3e9ead06bc413e23da14f03e02080f71dccb`.
Node26.13.0, fixed 1/60-second simulation steps, seeds37 and71, both existing
jails. the acquisition and measurement policies below are part of the result.
two seeds do not establish a typical player's earnings or upgrade payback time.

## reproduce

from a checkout with dependencies installed:

```sh
node --experimental-strip-types scripts/measure-economy.mjs /tmp/jailbirds-economy
```

the supplied directory receives twelve profile records, their minute snapshots
and generated worlds. output is not added to the repo. the script records the
checkout's HEAD. compare on a clean checkout and record any source changes.
the baseline numbers here are from the exact source above, not whichever
version is current when the command is run again.

## existing content fully purchased

setup grants exactly the sum of authored prices and sets rank6. it suppresses
arrivals, incidents and boosts only during acquisition. the player then routes
to and actually buys every pad. the harness asserts every purchase exists,
the grant is fully spent and no residents exist yet. it saves and restores
that emitted world, then restores normal arrivals/incidents/boost scheduling.
the grant and setup time are not earned-money or time-to-max measurements.

each profile runs600 simulation seconds with the player stationary, either
at the starting point or at the safe's collection point. no manual needs,
floor pickup, boost pickup or incident response. all hired helpers work.

| jail / seed | total new money | final wallet at start / safe | safe at start / safe | releases | rank money |
|---|---:|---:|---:|---:|---:|
| pine hill /37 |1090|340 /908|568 /0|47|340|
| pine hill /71 |1102|340 /920|580 /0|48|340|
| desert rock /37 |1084|340 /920|580 /0|47|340|
| desert rock /71 |1018|340 /876|536 /0|42|340|

all begin with zero money and end at rank10. total includes wallet, desk/safe
piles, collector bags and floor coins. each park pair has the same generated
money but a different accessible wallet. the collector moves desk/release
money to the safe, not home floor coins. floor coins reach the existing
eight-per-house cap,64 across the eight houses, in all these cases.

| jail / seed | check-in | release | rank | incident | home floor |
|---|---:|---:|---:|---:|---:|
| pine hill /37 |126|470|340|90|64|
| pine hill /71 |128|480|340|90|64|
| desert rock /37 |126|470|340|84|64|
| desert rock /71 |116|420|340|78|64|

check-in counts newly uniformed ids times the authored payment. release and
incident amounts use their event counters and authored payments. rank money
uses the existing accounting counter. home-floor money is the remaining
whole nonnegative balance, not an independent event counter. the script
asserts it is whole and nonnegative. faster generation cannot be inferred
from a capped stationary balance. desert rock's cost/coin-frequency scaling
does not imply twice the collected money under this policy.

## fresh, unserviced first two releases

fresh rank1 worlds receive no budget grant or purchases. the player checks in
two, leads them to a cell, waits away until their time is served, then returns
to their actually assigned cell and leads them to release. no manual needs.
the wait is away from the doorway so automatic pickup does not keep needy
residents following instead of serving time. this is a fixed limited policy,
not a representative complete new-player journey.

| jail / seed | simulation seconds | total new money | final wallet | rank money |
|---|---:|---:|---:|---:|
| pine hill /37 |114.5833|50|26|20|
| pine hill /71 |114.5833|50|26|20|
| desert rock /37 |114.5833|53|29|20|
| desert rock /71 |110.9667|53|29|20|

all end rank2 with two released and no purchases. these four cases do not
measure an active player's full-service earning potential.

## save evidence and limits

`tests/fixtures/v0.1.155-maxed-pine-hill.json` and
`tests/fixtures/v0.1.155-maxed-desert-rock.json` are the seed37 running-world
captures after600 seconds (start and safe respectively). they contain actual
engine-emitted residents/jobs, all old purchases, three escorts, all other
helper kinds, carried collector cash and occupied services. pine hill has a
stamped departure. desert rock has an active squabble. the restore test keeps
money, purchases, identity, bed/seat and served/recovery progress through four
reloads, then advances play. carried cash intentionally deposits into the safe
on reload, once. preserving bag location would be the wrong contract.

these do not replace the separate partial-payment, medical, boost or travel
tests. neither is a captured human save. the older v0.1.21 fixture has rank3,
37 coins and no purchases/helpers. it is not evidence of a maxed jail.

the twelve profiles reproduced unchanged end states and totals after adding
the event ledger and save checks, then again after moving the harness into
the repo. no gameplay source changed during that comparison. do not rebalance
old income from this small baseline. measure each proposed capability and a
working active-player policy before claiming its economic benefit.

## the gym and the wider way (#70)

the same script and policy as above, run on main (e51d807's engine and
content) and on this change, both from one checkout so the record's HEAD
field is the same for both: compare the engine, not that field. the gym is
one of the pads every maxed profile buys. its income is 2 per workout, into
the gym's pile; the script counts it under home floor, the remainder.

| jail / seed | total new money, main start / safe | with the gym start / safe | releases, main | with the gym |
|---|---|---|---|---|
| pine hill /37 |1614 /1584 |1532 /1708 |62 /60 |59 /62 |
| pine hill /71 |1578 /1626 |1504 /1690 |60 /63 |57 /61 |
| desert rock /37 |1590 /1626 |1702 /1718 |61 /63 |62 /63 |
| desert rock /71 |1414 /1590 |1700 /1508 |58 /61 |62 /58 |

home floor goes from 64 to 164..174: about a hundred coins of workouts in ten
minutes. most of the swing in the totals is the rank threshold: one rank
more or less in the window is 140 coins either way. fresh runs are unchanged
in money; the intake east door takes about 1.2s off the first two releases.

the first gym attempt cost about 5% (releases 57 against 62): residents who had
served their time walked off to the gym while a guard came to let them out,
and time served stopped while they were away. a done resident now waits at
home, and time served goes on on the way there and through the workout (not
the walk back). both are measured above, not
claimed: two seeds and a stationary player are not a typical player.

## room-stage service comparison

controlled600-second stationary-safe profiles, seeds37/71 in both jails.
start from the earlier engine-emitted empty-house maxed setups. assign
rank10 in every arm. capability arms assign the named stage purchases and
their paid values, not a natural purchase sequence or time-to-upgrade run.
arrivals, needs, incidents and helpers then run normally. no manual work.

`scripts/measure-service-visits.mjs CHECKOUT base|facilities|rooms SETUP_DIR`
reads those four earlier `maxed-jailN-SEED.json` files. use baseline outputs
from commit f7c3878, before the room implementation. the checkout argument
selects the actual engine/content to import. output records HEAD,dirty state
and runtime-file hashes. `base` buys no new stages, `facilities` buys the
kitchen/canteen/shower stages, `rooms` adds the cell stages too.

| jail / seed | completed meals, base / facilities / rooms | showers | new puddles | releases |
|---|---|---|---|---|
| pine hill /37 |46 /49 /36 |9 /20 /4 |3 /6 /2 |47 /41 /55 |
| pine hill /71 |40 /44 /31 |10 /10 /6 |4 /3 /2 |48 /48 /55 |
| desert rock /37 |42 /46 /36 |10 /13 /1 |5 /2 /0 |47 /44 /54 |
| desert rock /71 |42 /41 /36 |17 /9 /2 |4 /3 /0 |42 /48 /51 |

meals in these cases all use table1. table2's timing is tested directly,
not claimed exercised by this policy. toilet dirt is not counted as floor
poop. new floor puddles are counted by distinct emitted mess ids. these are
counts in the stated ten-minute windows, not a general throughput estimate.

the unbought-stage arm's final full-world hash matches the released engine
at2c6a3e9 in all four cases. capabilities do change the loop when purchased.
notably, faster facilities alone produced six rather than three puddles in
pine hill/37 and41 rather than47 releases. unchanged need decay does not
prove unchanged visit/mess counts. faster service, reservations, incidents
and the shared deterministic RNG interact. the combined room arm releases
more in all four cases, but that does not establish a universal improvement
or isolate any one cause. no old earnings or mess probabilities were tuned
to force an outcome. active manual-service balance remains unmeasured here.

## the collector banks (#70)

a hired collector now puts what it picks up straight into the player's money,
and it sweeps the coins in front of the cells too (and loose rewards), not
only the desks' and the gym's piles. there is no safe. ten minutes from three
captured maxed worlds, the player standing still at the start, the same engine
step either side: part 1's head (14a3991) against this change. `wallet` is new
money in hand, `lying` what is still on piles and floors (and in a bag) at the
end, `made` all new money. reproduce with a stationary ten-minute run over
`tests/fixtures/` on each engine; output is not kept in the repo.

| capture | wallet, before / now | lying, before / now | made, before / now | releases |
|---|---|---|---|---|
| v0.1.155 maxed pine hill |650 /1999 |1476 /43 |1376 /1880 |99 /102 |
| v0.1.155 maxed desert rock |810 /2090 |1004 /66 |1650 /2002 |108 /103 |
| part 1 desert rock, level 48 |3780 /5469 |1502 /42 |4834 /5401 |94 /95 |

before, a still player's cells filled to their eight coins and stopped, and
the desks' money sat in the safe. now a cell that is swept keeps dropping, so
a collector makes more money in all, about a third more in the old captures.
that is the cells' own unchanged pay going on, not a new rate: coin timing,
the eight-coin cap and every price are as they were. a player who walks over
her coins herself was already getting that money; this is the hired help
doing it for her, which is what she asked for. one seed per capture, not a
typical player.

## the later pads (#70)

sixteen pads past level 8, priced about with the level squared, so each is a
few minutes' play at the level it opens. desert rock is twice pine hill as
before. the ones a level-48 desert rock jail can buy now cost 57500 there, so
15000 in hand buys a few, not all, and the balloon (52) and rainbow (60) are
still ahead. only two change the loop: another collector, and the faster bus
(the gap between rides 4s to 2.5s to 1.5s, driving 180 to 240 to 300). the
bus still waits for room in the queue and beds still cap who checks in, so it
is not a measured income change. the rest are things to look at.
