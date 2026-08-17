// ==================== RESULT (so this is actually usable by a UI/API) ====================
interface Result<T = void> {
    success: boolean;
    message: string;
    data?: T;
}

// ==================== ITEM & SLOT ====================
class Item {
    constructor(public name: string, public price: number) { }
}

class Slot {
    constructor(public slotId: string, public item: Item, private quantity: number) { }

    getQuantity(): number {
        return this.quantity;
    }
    isAvailable(qty: number): boolean {
        return this.quantity >= qty;
    }
    reduce(qty: number): void {
        this.quantity -= qty;
    }
}

// ==================== INVENTORY ====================
class Inventory {
    private slots = new Map<string, Slot>();

    addSlot(slot: Slot): void {
        this.slots.set(slot.slotId, slot);
    }
    getSlot(slotId: string): Slot | undefined {
        return this.slots.get(slotId);
    }
}

// ==================== CART ====================
class Cart {
    private items = new Map<string, number>(); // slotId -> quantity

    add(slotId: string, qty: number): void {
        this.items.set(slotId, (this.items.get(slotId) ?? 0) + qty);
    }
    entries(): [string, number][] {
        return [...this.items.entries()];
    }
    isEmpty(): boolean {
        return this.items.size === 0;
    }
    clear(): void {
        this.items.clear();
    }
}

// ==================== STATE PATTERN ====================
// This is the one pattern worth actually using here — it makes
// invalid actions structurally impossible instead of relying on
// scattered if-checks.
interface VendingState {
    addToCart(machine: VendingMachine, slotId: string, qty: number): Result;
    confirmBooking(machine: VendingMachine): Result<number>;
    insertMoney(machine: VendingMachine, amount: number): Result;
    cancel(machine: VendingMachine): Result;
}

class IdleState implements VendingState {
    addToCart(machine: VendingMachine, slotId: string, qty: number): Result {
        return machine.doAddToCart(slotId, qty, new SelectingState());
    }
    confirmBooking(): Result<number> {
        return { success: false, message: "Cart is empty. Add items first." };
    }
    insertMoney(): Result {
        return { success: false, message: "Select items first." };
    }
    cancel(): Result {
        return { success: false, message: "Nothing to cancel." };
    }
}

class SelectingState implements VendingState {
    addToCart(machine: VendingMachine, slotId: string, qty: number): Result {
        return machine.doAddToCart(slotId, qty, new SelectingState());
    }
    confirmBooking(machine: VendingMachine): Result<number> {
        return machine.doConfirmBooking();
    }
    insertMoney(): Result {
        return { success: false, message: "Confirm your booking before paying." };
    }
    cancel(machine: VendingMachine): Result {
        return machine.doCancel();
    }
}

class AwaitingPaymentState implements VendingState {
    addToCart(): Result {
        return { success: false, message: "Cancel current order to change items." };
    }
    confirmBooking(): Result<number> {
        return { success: false, message: "Already confirmed, waiting for payment." };
    }
    insertMoney(machine: VendingMachine, amount: number): Result {
        return machine.doInsertMoney(amount);
    }
    cancel(machine: VendingMachine): Result {
        return machine.doCancel();
    }
}

// ==================== VENDING MACHINE (controller) ====================
class VendingMachine {
    private state: VendingState = new IdleState();
    private cart = new Cart();
    private insertedMoney = 0;
    private confirmedTotal = 0;

    constructor(private inventory: Inventory) { }

    // ---- Public API — delegates to current state ----
    addToCart(slotId: string, qty: number): Result {
        return this.state.addToCart(this, slotId, qty);
    }
    confirmBooking(): Result<number> {
        return this.state.confirmBooking(this);
    }
    insertMoney(amount: number): Result {
        return this.state.insertMoney(this, amount);
    }
    cancel(): Result {
        return this.state.cancel(this);
    }
    viewCart(): Result<{ name: string; qty: number }[]> {
        const items = this.cart.entries().map(([slotId, qty]) => ({
            name: this.inventory.getSlot(slotId)!.item.name,
            qty,
        }));
        return { success: true, message: "Cart contents.", data: items };
    }

    // ---- Internal methods, called only by state classes ----
    doAddToCart(slotId: string, qty: number, nextState: VendingState): Result {
        const slot = this.inventory.getSlot(slotId);
        if (!slot) return { success: false, message: "Invalid slot." };
        if (!slot.isAvailable(qty)) {
            return { success: false, message: `Only ${slot.getQuantity()} of ${slot.item.name} left.` };
        }
        this.cart.add(slotId, qty);
        this.state = nextState;
        return { success: true, message: `Added ${qty} x ${slot.item.name} to cart.` };
    }

    doConfirmBooking(): Result<number> {
        if (this.cart.isEmpty()) return { success: false, message: "Cart is empty." };

        // re-check stock right before locking in the price
        for (const [slotId, qty] of this.cart.entries()) {
            const slot = this.inventory.getSlot(slotId);
            if (!slot || !slot.isAvailable(qty)) {
                this.doCancel();
                return { success: false, message: `${slot?.item.name ?? slotId} went out of stock. Order cancelled.` };
            }
        }

        this.confirmedTotal = this.cart
            .entries()
            .reduce((sum, [slotId, qty]) => sum + this.inventory.getSlot(slotId)!.item.price * qty, 0);

        this.state = new AwaitingPaymentState();
        return { success: true, message: `Amount due: ${this.confirmedTotal}`, data: this.confirmedTotal };
    }

    doInsertMoney(amount: number): Result {
        this.insertedMoney += amount;

        if (this.insertedMoney < this.confirmedTotal) {
            return { success: true, message: `Balance due: ${this.confirmedTotal - this.insertedMoney}.` };
        }
        return this.dispenseAll();
    }

    private dispenseAll(): Result {
        const change = this.insertedMoney - this.confirmedTotal;
        const dispensed: string[] = [];

        for (const [slotId, qty] of this.cart.entries()) {
            const slot = this.inventory.getSlot(slotId)!;
            slot.reduce(qty);
            dispensed.push(`${slot.item.name} x${qty}`);
        }

        this.cart.clear();
        this.insertedMoney = 0;
        this.confirmedTotal = 0;
        this.state = new IdleState();

        return {
            success: true,
            message: `Dispensed: ${dispensed.join(", ")}.${change > 0 ? ` Change: ${change}.` : ""}`,
        };
    }

    doCancel(): Result {
        const refund = this.insertedMoney;
        this.cart.clear();
        this.insertedMoney = 0;
        this.confirmedTotal = 0;
        this.state = new IdleState();
        return { success: true, message: refund > 0 ? `Cancelled. Refunded: ${refund}.` : "Cancelled." };
    }
}

// ==================== DEMO ====================
const inventory = new Inventory();
inventory.addSlot(new Slot("A1", new Item("Coke", 25), 5));
inventory.addSlot(new Slot("A2", new Item("Chips", 20), 3));

const machine = new VendingMachine(inventory);

console.log(machine.addToCart("A1", 2));     // 2 Cokes
console.log(machine.addToCart("A2", 1));     // 1 Chips
console.log(machine.viewCart());

console.log(machine.confirmBooking());       // Amount due: 70

console.log(machine.insertMoney(50));        // Balance due: 20
console.log(machine.insertMoney(20));        // Dispensed, change: 0

console.log("---");

console.log(machine.insertMoney(10));        // "Select items first" — invalid state
console.log(machine.addToCart("A2", 5));     // "Only 2 of Chips left" — stock check