# LLD Review — Parking Lot & Vending Machine

- `parking-lot.ts` → teaches **SOLID principles**
- `vending-machine.ts` → teaches the **State design pattern**
- `elevator-system.ts` → teaches the **State design pattern**


---

## 1. Parking Lot — how it flows

```
Client
  │
  ▼
ParkingLot.getInstance() ──► creates 170 ParkingSlot objects once
  │                          (100 BIKE + 50 CAR + 20 TRUCK)
  │
  ▼
lot.park(vehicle)
  │
  ├─► allocationStrategy.findSlot(slots)   ← finds an empty slot
  ├─► slot.occupy(vehicle)                 ← marks slot as taken
  ├─► vehicle.startTime = now
  └─► new Ticket(vehicle, slot, now)       ← stored in activeTickets map
  │
  ▼
[ time passes ]
  │
  ▼
lot.unpark(vehicleId)
  │
  ├─► look up Ticket by vehicleId
  ├─► vehicle.endTime = now
  ├─► vehicle.calculatePrice()             ← base price + hourly rate
  ├─► slot.vacate()                        ← frees the slot
  └─► return bill
```

**One sentence version:** a vehicle is handed a `Ticket` when it occupies a `ParkingSlot`, and that ticket is destroyed and turned into a bill when it leaves.

### Objects that exist at runtime

| Object | How many | When created |
|---|---|---|
| `ParkingLot` | 1 (singleton) | once, on first `getInstance()` call |
| `SlotAllocationStrategy` | 1 | injected at that same first call |
| `ParkingSlot` | 170 (100+50+20) | once, inside the constructor |
| `Vehicle` (Bike/Car/Truck) | 1 per vehicle that enters | whenever a car/bike/truck arrives |
| `Ticket` | 1 per **active** parking session | on `park()`, destroyed on `unpark()` |

### Class-by-class cheat sheet

| Class | Properties | Key methods | Job |
|---|---|---|---|
| `Vehicle` (abstract) | `id`, `type`, `startTime`, `endTime` | `calculatePrice()`, `getBasePrice()`, `getHourlyRate()` | Knows its own price |
| `Bike / Car / Truck` | (inherited) | override the two price methods | Just numbers — no new logic |
| `ParkingSlot` | `slotId`, `type`, `occupiedBy` (private) | `isOccupied()`, `occupy()`, `vacate()` | Physical slot state, nothing else |
| `SlotAllocationStrategy` | — | `findSlot(slots)` | One-method interface — the "which slot" decision |
| `Ticket` | `vehicle`, `slot`, `issuedAt` | — (pure data) | Business record of a session |
| `ParkingLot` | `slotsByType` (map), `activeTickets` (map), `allocationStrategy` | `park()`, `unpark()`, `availableSlots()` | Orchestrator — the only class that talks to everyone else |

### Design review

**What's right:**
- **S**RP: `Vehicle` only prices itself, `ParkingSlot` only tracks occupancy, `Ticket` is just a record. Nobody does two jobs.
- **O**CP: adding `Bus` (or `Motorcycle`, `EV`) needs zero edits to `ParkingLot`, `ParkingSlot`, or `Vehicle` — just a new subclass with two numbers.
- **L**SP: `ParkingLot` only ever holds a `Vehicle` reference, never `Bike`/`Car` specifically — any subclass works transparently.
- **I**SP: `SlotAllocationStrategy` is one method. A strategy author never has to implement pricing or ticketing they don't care about.
- **D**IP: `ParkingLot` depends on the `SlotAllocationStrategy` interface, injected in the constructor — swap `FirstAvailableStrategy` for `NearestToEntranceStrategy` with zero changes to `ParkingLot`.

**Two things worth fixing before you add features:**
1. `VehicleType.BUS` exists in the enum, but there's no `Bus` class and no slot pool for it in `initSlots()`. Right now if a `Bus` type ever reached `park()`, `slotsByType.get(BUS)` would return `undefined` → silently fails. Either remove `BUS` from the enum for now, or add the `Bus` class + `initSlots(BUS, n)` together.
2. `ParkingLot` is a classic **Singleton**, which makes it hard to reset state between tests (the instance persists for the whole process). If you ever add tests, consider exposing a `ParkingLot.resetForTests()` or switching to plain dependency injection instead of a static singleton.

---

## 2. Vending Machine — how it flows

```
IdleState
  │  addToCart(slotId, qty)
  ▼
SelectingState  ◄──────────────┐
  │  addToCart (more items)    │ (loops back to itself)
  │  confirmBooking()          │
  ▼                            │
AwaitingPaymentState           │
  │  insertMoney(amount)       │
  │    ├─ not enough → stay here, report balance due
  │    └─ enough → dispense items + change → back to IdleState
  │
  │  cancel() [can be called from any state] → refund → IdleState
```

**One sentence version:** the machine's current `VendingState` object decides which actions are even legal right now — there is no `if (state === 'X')` scattered anywhere.

### Objects that exist at runtime

| Object | How many | When created |
|---|---|---|
| `Inventory` | 1 | once, at machine setup |
| `Slot` | 1 per physical vending slot (e.g. `A1`, `A2`) | once, at machine setup |
| `Item` | 1 per product type | once, at machine setup |
| `VendingMachine` | 1 | once |
| `Cart` | 1 (lives inside the machine) | once, cleared/reused every order |
| `VendingState` (Idle/Selecting/AwaitingPayment) | 1 **at a time** | a new instance is created on every transition |

### Class-by-class cheat sheet

| Class | Properties | Key methods | Job |
|---|---|---|---|
| `Item` | `name`, `price` | — | Pure data |
| `Slot` | `slotId`, `item`, `quantity` (private) | `isAvailable()`, `reduce()` | Stock for one physical slot |
| `Inventory` | `slots` (map) | `addSlot()`, `getSlot()` | Slot lookup |
| `Cart` | `items` (map: slotId → qty) | `add()`, `entries()`, `clear()` | What the customer has picked, not yet paid |
| `VendingState` (interface) | — | `addToCart`, `confirmBooking`, `insertMoney`, `cancel` | Defines what's legal in a given state |
| `IdleState` / `SelectingState` / `AwaitingPaymentState` | — | same 4 methods, different behavior | Each state only allows what actually makes sense |
| `VendingMachine` | `state`, `cart`, `insertedMoney`, `confirmedTotal` | public API delegates to `state`; `do*` methods hold real logic | The only class that mutates money/cart/state |

### Design review

**What's right:**
- **State pattern is the correct call here.** Without it you'd need `if (state === 'idle') ... else if (state === 'selecting') ...` checks inside every method. Here, calling `insertMoney()` while `IdleState` is active is *impossible to get wrong* — `IdleState.insertMoney()` just returns a failure `Result`, no branching needed.
- **`Result<T>` return type** instead of throwing exceptions for expected failures ("only 2 chips left", "cart empty") — good for a UI/API consumer, since callers don't need try/catch for normal business flow.
- **Re-checking stock in `confirmBooking()`** even though it was already checked in `addToCart()` — correct defensive touch, since time passes between adding to cart and confirming.

**Two small things worth knowing:**
1. Compare this to `parking-lot.ts`: `unpark()` there *throws* on a missing ticket, while every failure here returns a `Result`. Pick one error-handling style across your whole codebase — mixing "throw for domain errors" and "return Result for domain errors" makes callers guess which one they're dealing with.
2. `IdleState`, `SelectingState`, etc. are stateless (no fields) but a **new instance is allocated on every transition** (e.g. `new SelectingState()` inside `doAddToCart`). Since they hold no data, you could make them **singletons** (`const SELECTING = new SelectingState()`) and reuse the same instance everywhere — purely a minor efficiency/clarity win, not a bug.

---

---

## 3. Elevator System — how it flows

```
Person presses UP/DOWN on a floor (EXTERNAL button)
  │
  ▼
ElevatorController.requestElevator(floor, direction)
  │
  ├─► strategy.selectElevator(elevators, floor, direction)  ← picks the best car
  └─► elevator.addRequest(floor)
        │
        ├─ floor is above current position → goes into upRequests, kept sorted ASC
        │  (next stop is always upRequests[0] — this is your "up: min priority")
        └─ floor is below current position → goes into downRequests, kept sorted DESC
           (next stop is always downRequests[0] — this is your "down: max priority")
  │
  ▼
Person steps inside, presses a floor number (INTERNAL button — "click floor no")
  │
  ▼
ElevatorController.selectFloor(elevatorId, floor)
  │
  └─► same elevator.addRequest(floor) — internal and external
      requests are treated identically once they're just "a floor"
  │
  ▼
ElevatorController.tick()   ← called repeatedly (e.g. every 2 sec, on a timer)
  │
  └─► every elevator.step()
        ├─ moves current floor by 1 toward its direction
        ├─ if that floor matches the next request → opens door, removes it
        └─ if no requests left in that direction → flips direction, or goes IDLE
```

**One sentence version:** a request is just "a floor," it goes into a sorted queue based on whether it's above or below the car, and the car keeps moving one floor at a time until both queues are empty.

### Objects that exist at runtime

| Object | How many | When created |
|---|---|---|
| `ElevatorController` | 1 (per building) | once, at setup |
| `SchedulingStrategy` | 1 | injected at that same setup |
| `Elevator` | 1 per physical car (e.g. 2) | once, inside `ElevatorController`'s constructor |
| `upRequests` / `downRequests` entries | 1 number per pending floor | added on every button press, removed once served |

### Class-by-class cheat sheet

| Class | Properties | Key methods | Job |
|---|---|---|---|
| `Elevator` | `id`, `currentFloor`, `direction`, `isDoorOpen`, `minFloor`, `maxFloor`, `capacity`, `upRequests`, `downRequests` | `addRequest()`, `step()`, `hasPendingRequests()` | Owns one car's physical state and its own queue |
| `SchedulingStrategy` (interface) | — | `selectElevator(elevators, floor, direction)` | The "which car answers this call" decision |
| `NearestElevatorStrategy` | — | `selectElevator()` | Default strategy: closest car wins |
| `ElevatorController` | `elevators[]`, `strategy` | `requestElevator()`, `selectFloor()`, `tick()`, `status()` | The building's dispatcher — only class that knows multiple elevators exist |

### Design review

**What's right, straight from your notes:**
- Splitting **internal** ("click floor no", inside the car) from **external** (up/down on a floor) button presses is exactly correct — real elevator systems separate these because external requests need *routing* (which car?) while internal ones don't (you're already inside one).
- Your "up → min priority, down → max priority" instinct is the real algorithm elevators use (closely related to the SCAN/LOOK disk-scheduling algorithm) — it's why the code always serves `upRequests[0]` (smallest pending floor above) while going up, and `downRequests[0]` (largest pending floor below) while going down, instead of just serving requests in the order they arrived.
- Keeping `direction`, `min/max floor`, `currentFloor`, and capacity on the `Elevator` class itself (as in your `class Elevator { direction; max,min; currentFloor; person; state }` sketch) is the right home for that data — it's per-car state, not building-wide state.

**Two things worth knowing as you build on this:**
1. This uses a plain sorted array for the "priority" behavior instead of a real min-heap/max-heap, to keep the code approachable — `Array.sort()` on every insert is O(n log n) instead of a heap's O(log n). Fine for a handful of pending requests per elevator; if you ever need this to scale to hundreds of pending floors, swap the array for an actual heap — nothing outside `Elevator.addRequest()`/`step()` would need to change.
2. `NearestElevatorStrategy` only looks at distance, not direction — it can assign a car that's moving *away* from the caller. A smarter follow-up (the natural "feature" to add next) is a strategy that prefers a car already heading toward the caller in the same direction, and only falls back to "nearest idle" otherwise. That's a new class implementing `SchedulingStrategy` — `ElevatorController` won't need to change at all, same as swapping `FirstAvailableStrategy` in the parking lot.

---

## Where to look when you add a feature

- New vehicle type → add a `Vehicle` subclass in `parking-lot.ts`, plus one `initSlots()` call. Don't touch `ParkingLot`, `ParkingSlot`, or `Ticket`.
- New pricing rule (e.g. daily cap, weekend discount) → change `Vehicle.calculatePrice()` only.
- New slot-picking rule (e.g. "closest to elevator") → add a new class implementing `SlotAllocationStrategy`. Don't touch `ParkingLot`.
- New vending machine action (e.g. "restock", "refund partial") → add a method to the `VendingState` interface + implement it in all three state classes (even if most just return a failure `Result`), then a matching `do*` method on `VendingMachine`.
- New machine state (e.g. "OutOfServiceState", "DispensingState") → implement `VendingState`, decide which existing states can transition into it.
- New elevator dispatch logic (e.g. "prefer same-direction car") → add a new class implementing `SchedulingStrategy` in `elevator-system.ts`. Don't touch `ElevatorController` or `Elevator`.
- New elevator behavior (e.g. max weight check, door-open timeout, emergency stop) → lives on `Elevator` itself, since that's the class that owns physical car state.

Tell me what feature you want to add next and I'll show exactly which of the tables above it touches.