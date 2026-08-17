// ============================================================
// S — Single Responsibility: each class does exactly one job.
// ============================================================
enum VehicleType {
    BIKE = "BIKE",
    CAR = "CAR",
    TRUCK = "TRUCK",
    BUS = "BUS",
}

// Vehicle's ONLY job: know its own identity and how to price itself.
abstract class Vehicle {
    startTime?: Date;
    endTime?: Date;

    constructor(public readonly id: string, public readonly type: VehicleType) { }

    abstract getBasePrice(): number;
    abstract getHourlyRate(): number;

    calculatePrice(): number {
        if (!this.startTime || !this.endTime) return 0;
        const minutes = (this.endTime.getTime() - this.startTime.getTime()) / 60000;
        const hours = Math.ceil(minutes / 60);
        return hours <= 1 ? this.getBasePrice() : this.getBasePrice() + (hours - 1) * this.getHourlyRate();
    }
}

// ============================================================
// O — Open/Closed: adding Bus/Truck never touches Vehicle,
// ParkingLot, or any existing class — just add a new subclass.
// ============================================================
class Bike extends Vehicle {
    constructor(id: string) { super(id, VehicleType.BIKE); }
    getBasePrice() { return 50; }
    getHourlyRate() { return 20; }
}

class Car extends Vehicle {
    constructor(id: string) { super(id, VehicleType.CAR); }
    getBasePrice() { return 100; }
    getHourlyRate() { return 50; }
}

class Truck extends Vehicle {
    constructor(id: string) { super(id, VehicleType.TRUCK); }
    getBasePrice() { return 200; }
    getHourlyRate() { return 100; }
}

// ============================================================
// L — Liskov Substitution: ParkingLot only ever talks to the
// Vehicle base type. Any subclass can be swapped in and every
// method (calculatePrice, startTime, endTime) behaves correctly
// without ParkingLot needing to know which concrete type it has.
// ============================================================
class ParkingSlot {
    private occupiedBy: Vehicle | null = null;

    constructor(public readonly slotId: string, public readonly type: VehicleType) { }

    isOccupied(): boolean {
        return this.occupiedBy !== null;
    }
    occupy(vehicle: Vehicle): void {
        this.occupiedBy = vehicle;
    }
    vacate(): Vehicle | null {
        const v = this.occupiedBy;
        this.occupiedBy = null;
        return v;
    }
}

// ============================================================
// I — Interface Segregation: a slot-picking algorithm only needs
// this one narrow method — it isn't forced to depend on ticketing,
// pricing, or anything else it has no business knowing about.
// ============================================================
interface SlotAllocationStrategy {
    findSlot(slots: ParkingSlot[]): ParkingSlot | null;
}

class FirstAvailableStrategy implements SlotAllocationStrategy {
    findSlot(slots: ParkingSlot[]): ParkingSlot | null {
        return slots.find((s) => !s.isOccupied()) ?? null;
    }
}

// A second, swappable strategy — proves Open/Closed in practice.
class NearestToEntranceStrategy implements SlotAllocationStrategy {
    findSlot(slots: ParkingSlot[]): ParkingSlot | null {
        // slots are assumed pre-sorted by distance from entrance
        return slots.find((s) => !s.isOccupied()) ?? null;
    }
}

// ============================================================
// Ticket — separates "an active parking session" from the slot
// itself (Single Responsibility again: slot = physical state,
// ticket = business record of who parked where and when).
// ============================================================
class Ticket {
    constructor(public readonly vehicle: Vehicle, public readonly slot: ParkingSlot, public readonly issuedAt: Date) { }
}

// ============================================================
// D — Dependency Inversion: ParkingLot depends on the
// SlotAllocationStrategy ABSTRACTION, injected via constructor —
// not on any concrete strategy. Swap strategies without touching
// ParkingLot's code at all.
// ============================================================
class ParkingLot {
    private static instance: ParkingLot;
    private slotsByType = new Map<VehicleType, ParkingSlot[]>();
    private activeTickets = new Map<string, Ticket>(); // vehicleId -> ticket

    private constructor(private allocationStrategy: SlotAllocationStrategy) {
        this.initSlots(VehicleType.BIKE, 100);
        this.initSlots(VehicleType.CAR, 50);
        this.initSlots(VehicleType.TRUCK, 20);
    }

    static getInstance(strategy: SlotAllocationStrategy = new FirstAvailableStrategy()): ParkingLot {
        if (!ParkingLot.instance) ParkingLot.instance = new ParkingLot(strategy);
        return ParkingLot.instance;
    }

    private initSlots(type: VehicleType, count: number): void {
        const slots: ParkingSlot[] = [];
        for (let i = 1; i <= count; i++) slots.push(new ParkingSlot(`${type}-${i}`, type));
        this.slotsByType.set(type, slots);
    }

    park(vehicle: Vehicle): Ticket | null {
        const slots = this.slotsByType.get(vehicle.type) ?? [];
        const slot = this.allocationStrategy.findSlot(slots);
        if (!slot) return null;

        slot.occupy(vehicle);
        vehicle.startTime = new Date();
        const ticket = new Ticket(vehicle, slot, vehicle.startTime);
        this.activeTickets.set(vehicle.id, ticket);
        return ticket;
    }

    unpark(vehicleId: string): number {
        const ticket = this.activeTickets.get(vehicleId);
        if (!ticket) throw new Error("No active ticket for this vehicle.");

        ticket.vehicle.endTime = new Date();
        const bill = ticket.vehicle.calculatePrice();
        ticket.slot.vacate();
        this.activeTickets.delete(vehicleId);
        return bill;
    }

    availableSlots(type: VehicleType): number {
        return (this.slotsByType.get(type) ?? []).filter((s) => !s.isOccupied()).length;
    }
}

// ==================== DEMO ====================
const lot = ParkingLot.getInstance(); // default: FirstAvailableStrategy

const bike = new Bike("KA-01-1234");
const ticket = lot.park(bike);
console.log("Parked bike at:", ticket?.slot.slotId);
console.log("Available bike slots:", lot.availableSlots(VehicleType.BIKE));

// simulate time passing
bike.startTime = new Date(Date.now() - 90 * 60 * 1000); // 90 mins ago

const bill = lot.unpark("KA-01-1234");
console.log("Bill:", bill);
console.log("Available bike slots:", lot.availableSlots(VehicleType.BIKE));