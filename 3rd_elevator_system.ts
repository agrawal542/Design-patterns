// ============================================================
// Elevator System — matches your notes:
//   - Elevator has 3 states: UP / DOWN / IDLE
//   - Two kinds of button press: INTERNAL (inside the car —
//     "click floor no") and EXTERNAL (on each floor — "up/down")
//   - Requests are served with a SCAN-style priority: UP
//     requests are visited in ascending floor order (min first),
//     DOWN requests in descending floor order (max first) —
//     this is exactly the "up-min / down-max priority" in your
//     sketch, it just avoids needing a real heap library.
// ============================================================

enum Direction {
    UP = "UP",
    DOWN = "DOWN",
    IDLE = "IDLE",
}

// ============================================================
// S — Single Responsibility: Elevator only tracks car state
// and its own pending floor requests. It has no idea how many
// other elevators exist or how requests get routed to it.
// ============================================================
class Elevator {
    currentFloor: number;
    direction: Direction = Direction.IDLE;
    isDoorOpen = false;

    // "up min / down max priority" from your notes:
    // upRequests always sorted ascending  -> next stop = upRequests[0]
    // downRequests always sorted descending -> next stop = downRequests[0]
    private upRequests: number[] = [];
    private downRequests: number[] = [];

    constructor(
        public readonly id: string,
        public readonly minFloor: number,
        public readonly maxFloor: number,
        public readonly capacity: number,
        startFloor: number = minFloor
    ) {
        this.currentFloor = startFloor;
    }

    // Called for BOTH internal ("click floor no") and external
    // ("up"/"down" button on a floor) requests — an elevator
    // doesn't care which button type triggered it, only the floor.
    addRequest(floor: number): void {
        if (floor < this.minFloor || floor > this.maxFloor) {
            throw new Error(`Floor ${floor} is out of range.`);
        }
        if (floor === this.currentFloor) return;

        if (floor > this.currentFloor) {
            if (!this.upRequests.includes(floor)) this.upRequests.push(floor);
            this.upRequests.sort((a, b) => a - b); // min first
        } else {
            if (!this.downRequests.includes(floor)) this.downRequests.push(floor);
            this.downRequests.sort((a, b) => b - a); // max first
        }

        if (this.direction === Direction.IDLE) {
            this.direction = floor > this.currentFloor ? Direction.UP : Direction.DOWN;
        }
    }

    // Moves the car by one floor. Call this repeatedly (e.g. once
    // per "tick") to simulate the elevator running.
    step(): void {
        this.isDoorOpen = false;

        if (this.direction === Direction.UP) {
            this.currentFloor++;
            if (this.upRequests[0] === this.currentFloor) {
                this.upRequests.shift();
                this.openDoor();
            }
            if (this.upRequests.length === 0) {
                this.direction = this.downRequests.length > 0 ? Direction.DOWN : Direction.IDLE;
            }
        } else if (this.direction === Direction.DOWN) {
            this.currentFloor--;
            if (this.downRequests[0] === this.currentFloor) {
                this.downRequests.shift();
                this.openDoor();
            }
            if (this.downRequests.length === 0) {
                this.direction = this.upRequests.length > 0 ? Direction.UP : Direction.IDLE;
            }
        }
    }

    private openDoor(): void {
        this.isDoorOpen = true;
    }

    hasPendingRequests(): boolean {
        return this.upRequests.length > 0 || this.downRequests.length > 0;
    }
}

// ============================================================
// I — Interface Segregation: a scheduling algorithm only needs
// this one method — it has no business knowing about doors,
// capacity checks, or how a floor request even got created.
//
// D — Dependency Inversion: ElevatorController depends on this
// ABSTRACTION (injected via constructor), not on a concrete
// algorithm. Swap in a smarter strategy later with zero changes
// to ElevatorController.
// ============================================================
interface SchedulingStrategy {
    selectElevator(elevators: Elevator[], floor: number, direction: Direction): Elevator;
}

// O — Open/Closed: this is the *default* strategy. A smarter one
// (e.g. "prefer an elevator already moving toward the caller in
// the same direction") can be added later as its own class —
// ElevatorController never needs to change.
class NearestElevatorStrategy implements SchedulingStrategy {
    selectElevator(elevators: Elevator[], floor: number): Elevator {
        return elevators.reduce((best, e) =>
            Math.abs(e.currentFloor - floor) < Math.abs(best.currentFloor - floor) ? e : best
        );
    }
}

// ============================================================
// ElevatorController — the "building's brain". Owns all
// elevators and decides which one answers each external call.
// This is the only class that knows multiple elevators exist.
// ============================================================
class ElevatorController {
    private elevators: Elevator[] = [];

    constructor(
        numElevators: number,
        minFloor: number,
        maxFloor: number,
        capacity: number,
        private strategy: SchedulingStrategy = new NearestElevatorStrategy()
    ) {
        for (let i = 1; i <= numElevators; i++) {
            this.elevators.push(new Elevator(`E${i}`, minFloor, maxFloor, capacity));
        }
    }

    // EXTERNAL button press — someone on a floor presses up/down.
    // Returns which elevator id was assigned, so the UI can light
    // up "Elevator 2 is coming" style indicators.
    requestElevator(floor: number, direction: Direction): string {
        const elevator = this.strategy.selectElevator(this.elevators, floor, direction);
        elevator.addRequest(floor);
        return elevator.id;
    }

    // INTERNAL button press — someone already inside a specific
    // car picks a destination floor ("click floor no" in your notes).
    selectFloor(elevatorId: string, floor: number): void {
        const elevator = this.elevators.find((e) => e.id === elevatorId);
        if (!elevator) throw new Error(`No elevator with id ${elevatorId}`);
        elevator.addRequest(floor);
    }

    // Advances every elevator by one floor — call this on a timer
    // in a real system (e.g. every 2 seconds).
    tick(): void {
        this.elevators.forEach((e) => e.step());
    }

    status(): { id: string; floor: number; direction: Direction; doorOpen: boolean }[] {
        return this.elevators.map((e) => ({
            id: e.id,
            floor: e.currentFloor,
            direction: e.direction,
            doorOpen: e.isDoorOpen,
        }));
    }
}

// ==================== DEMO ====================
const building = new ElevatorController(2, 0, 10, 8); // 2 elevators, floors 0-10

console.log("Initial:", building.status());

// Person on floor 5 presses "up"
const assigned = building.requestElevator(5, Direction.UP);
console.log(`Elevator ${assigned} assigned to floor 5`);

// That same person, once inside, presses floor 9
building.selectFloor(assigned, 9);

// Simulate the elevator running until all requests are done
for (let i = 0; i < 10; i++) {
    building.tick();
    console.log(`Tick ${i + 1}:`, building.status());
}