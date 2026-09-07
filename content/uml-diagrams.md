# UML Diagrams - Complete Interview Guide

## Table of Contents
1. [What is UML?](#what-is-uml)
2. [Class Diagrams](#class-diagrams)
3. [Class Relationships](#class-relationships)
4. [Use Case Diagrams](#use-case-diagrams)
5. [Sequence Diagrams](#sequence-diagrams)
6. [Cheat Sheet](#cheat-sheet)

---

## What is UML?

**UML (Unified Modeling Language)** is a standardized visual language for modeling software systems. It's a notation, not a methodology — it describes *how to express* a design, not *how to build* it.

### The 14 UML Diagram Types

```mermaid
flowchart TD
    UML["UML - 14 Diagram Types"]
    UML --> S["STRUCTURAL (static structure)"]
    UML --> B["BEHAVIORAL (dynamic behavior)"]
    S --> S1["Class Diagram"]
    S --> S2["Object Diagram"]
    S --> S3["Component Diagram"]
    S --> S4["Deployment Diagram"]
    S --> S5["Package Diagram"]
    S --> S6["Composite Structure"]
    S --> S7["Profile Diagram"]
    B --> B1["Use Case Diagram"]
    B --> B2["Activity Diagram"]
    B --> B3["State Machine Diagram"]
    B --> B4["Sequence Diagram"]
    B --> B5["Communication Diagram"]
    B --> B6["Interaction Overview"]
    B --> B7["Timing Diagram"]
```

### Most Important for Interviews

| Diagram | Type | Shows | Used for |
|---------|------|-------|----------|
| **Class Diagram** | Structural | Classes, attributes, methods, relationships | OOP design, system architecture |
| **Use Case Diagram** | Behavioral | Actors, system functionality, boundaries | Requirements gathering |
| **Sequence Diagram** | Behavioral | Message flow over time between objects | Interaction design, APIs |

---

## Class Diagrams

**Purpose**: Show the static structure of a system — classes, their attributes/methods, and how they relate.

### Class Notation

```mermaid
classDiagram
    class ClassName {
        -string name
        -int age
        +double balance
        +string getName()
        +void deposit(double amount)
        #bool withdraw(double amount)
    }
```

**Visibility symbols** (same in UML and Mermaid):

| Symbol | Visibility |
|--------|------------|
| `+` | public |
| `-` | private |
| `#` | protected |
| `~` | package |

### Example: BankAccount Class

```mermaid
classDiagram
    class BankAccount {
        -string accountNumber
        -string owner
        -double balance
        -int pin
        +BankAccount(owner, balance)
        +double getBalance(pin)
        +void deposit(double amount)
        +bool withdraw(double amount, pin)
        -bool verifyPin(pin)
    }
```

**C++ equivalent:**
```cpp
class BankAccount {
private:
    string accountNumber;
    string owner;
    double balance;
    int pin;

    bool verifyPin(int input) const { return input == pin; }

public:
    BankAccount(string o, double b, int p)
        : owner(o), balance(b), pin(p) {}

    double getBalance(int inputPin) const {
        return verifyPin(inputPin) ? balance : -1;
    }

    void deposit(double amount) {
        if (amount > 0) balance += amount;
    }

    bool withdraw(double amount, int inputPin) {
        if (!verifyPin(inputPin)) return false;
        if (amount <= balance) { balance -= amount; return true; }
        return false;
    }
};
```

### Abstract Class & Interface Notation

```mermaid
classDiagram
    class Shape {
        <<abstract>>
        #string color
        +double area()*
        +void draw()*
    }
    class Comparable {
        <<interface>>
        +int compareTo(o)*
    }
```

```cpp
// Abstract class - abstract methods marked with * in Mermaid
class Shape {
protected:
    string color;
public:
    virtual double area() const = 0;   // abstract method
    virtual void draw() const = 0;
    virtual ~Shape() {}
};

// Interface - «interface» stereotype
class Comparable {
public:
    virtual int compareTo(const Comparable& other) const = 0;
    virtual ~Comparable() {}
};
```

### Multiplicity Notation

**Shows how many objects participate in a relationship.**

| Symbol | Meaning |
|--------|---------|
| `1` | Exactly one |
| `0..1` | Zero or one |
| `*` | Zero or more |
| `1..*` | One or more |
| `0..*` | Zero or more (same as *) |
| `2..4` | Two to four |

```mermaid
classDiagram
    class Order {
        +int id
    }
    class OrderItem {
        +int quantity
    }
    Order "1" --> "1..*" OrderItem : contains
```

---

## Class Relationships

**The four fundamental relationships** between classes: dependency, association, aggregation, and composition. Ordered from **weakest to strongest coupling**.

```mermaid
flowchart LR
    D["Dependency (uses)"] --> A["Association (knows)"]
    A --> AG["Aggregation (has-a, weak)"]
    AG --> C["Composition (has-a, strong)"]
    C --> I["Inheritance (is-a)"]
```

### 1. Dependency (Uses)

**Definition**: The weakest relationship. Class A *uses* class B temporarily — as a parameter, local variable, or return type. No member, no lasting connection.

```cpp
#include <iostream>
#include <string>
using namespace std;

class Printer {
public:
    void print(const string& text) {   // B used as parameter
        cout << text << endl;
    }
};

class Report {
public:
    // Report DEPENDS ON Printer - only during this call
    void generate(const string& data, Printer& printer) {
        printer.print("Report: " + data);   // uses, doesn't own
    }
};

int main() {
    Printer printer;
    Report report;
    report.generate("Q3 Sales", printer);
    return 0;
}
```

```mermaid
classDiagram
    class Report {
        +generate(data, printer) void
    }
    class Printer {
        +print(text) void
    }
    Report ..> Printer : depends on
```

**Key**: Printer can be deleted right after; Report never stores it.

### 2. Association (Knows)

**Definition**: A lasting "knows about" relationship. Class A holds a reference/pointer to B as a member, but doesn't own its lifetime. Both objects live independently.

```cpp
#include <iostream>
#include <string>
using namespace std;

class Doctor {
public:
    string name;
    Doctor(string n) : name(n) {}
    void treat() { cout << name << " treats patient" << endl; }
};

class Patient {
private:
    Doctor* doctor;      // knows doctor - does NOT own
    string name;
public:
    Patient(string n) : name(n), doctor(nullptr) {}

    void assignDoctor(Doctor* d) { doctor = d; }   // association formed

    void visit() {
        if (doctor) {
            cout << name << " visits ";
            doctor->treat();
        }
    }
};

int main() {
    Doctor dr("Dr. Smith");     // lives independently
    Patient pat("Alice");

    pat.assignDoctor(&dr);      // they know each other
    pat.visit();                // Alice visits Dr. Smith treats patient

    // Both dr and pat destroyed at scope end - no ownership involved
    return 0;
}
```

```mermaid
classDiagram
    class Patient {
        -Doctor* doctor
        +assignDoctor(d) void
        +visit() void
    }
    class Doctor {
        +string name
        +treat() void
    }
    Patient --> Doctor : knows
```

**Key**: Unlike dependency, the association *persists* as a member — but the lifetime is external.

### 3. Aggregation (Has-a, weak)

**Definition**: "Has-a" where the container does **NOT own** the contained object. The contained object can exist and be shared independently. Whole-part relationship with shared lifetime.

```cpp
#include <iostream>
#include <vector>
#include <string>
using namespace std;

class Student {
public:
    string name;
    Student(string n) : name(n) {}
    void study() { cout << name << " is studying" << endl; }
};

class School {
private:
    string name;
    vector<Student*> students;   // references students - doesn't own them

public:
    School(string n) : name(n) {}

    void addStudent(Student* s) { students.push_back(s); }

    void startClasses() {
        cout << name << " classes started: ";
        for (Student* s : students) s->study();
    }
};

int main() {
    Student alice("Alice"), bob("Bob");   // students exist independently

    School school("Greenwood High");
    school.addStudent(&alice);            // school aggregates them
    school.addStudent(&bob);

    school.startClasses();
    // Greenwood High classes started: Alice is studying Bob is studying

    // Students survive even if the school is destroyed
    return 0;
}
```

```mermaid
classDiagram
    class School {
        -Student* students
        +addStudent(s) void
        +startClasses() void
    }
    class Student {
        +string name
        +study() void
    }
    School o-- Student : aggregates
```

**Key**: Same as association in C++ (pointer member), but *conceptually* expresses whole-part. The container may be destroyed while the parts live on.

### 4. Composition (Has-a, strong)

**Definition**: "Has-a" where the container **OWNS** the contained object. The part cannot exist without the whole. Same lifetime — when the container dies, its parts die with it.

```cpp
#include <iostream>
#include <string>
using namespace std;

class Heart {
public:
    Heart() { cout << "Heart created" << endl; }
    ~Heart() { cout << "Heart destroyed" << endl; }
    void beat() { cout << "Lub-dub" << endl; }
};

class Person {
private:
    string name;
    Heart heart;              // value member - Person OWNS Heart

public:
    Person(string n) : name(n), heart() {}
    // When Person is destroyed, Heart is automatically destroyed too

    void live() { heart.beat(); }
};

int main() {
    {
        Person p("Alice");
        p.live();   // Heart created / Lub-dub
    }   // scope ends → "Heart destroyed" (Person destructor ran first)
    return 0;
}
```

```mermaid
classDiagram
    class Person {
        -Heart heart
        +live() void
    }
    class Heart {
        +beat() void
    }
    Person *-- Heart : composes
```

**Key**: Value members / `unique_ptr` — deterministic ownership, automatic cleanup.

### 5. Inheritance (Is-a)

**Definition**: A derived class *is a* specialized version of the base class. The strongest relationship — full interface and behavior inheritance.

```cpp
class Animal {
public:
    virtual void makeSound() const { }
    virtual ~Animal() {}
};

class Dog : public Animal {          // Dog is-a Animal
public:
    void makeSound() const override { }
};
```

```mermaid
classDiagram
    Animal <|-- Dog : is-a
    Animal <|-- Cat : is-a
    class Animal {
        +makeSound() void
    }
    class Dog {
        +fetch() void
    }
    class Cat {
        +purr() void
    }
```

### Relationship Comparison

```mermaid
flowchart LR
    R1["dotted arrow = dependency (uses)"]
    R2["solid line = association (knows)"]
    R3["hollow diamond = aggregation (weak has-a)"]
    R4["filled diamond = composition (strong has-a)"]
    R5["hollow triangle = inheritance (is-a)"]

    R1 --> R2 --> R3 --> R4 --> R5
```

**UML arrow syntax** (used in class diagrams, not flowcharts):

```mermaid
classDiagram
    class Report
    class Printer
    class Patient
    class Doctor
    class School
    class Student
    class Person
    class Heart
    class Animal
    class Dog

    Report ..> Printer : dependency
    Patient --> Doctor : association
    School o-- Student : aggregation
    Person *-- Heart : composition
    Animal <|-- Dog : inheritance
```

| Relationship | Member? | Owns lifetime? | C++ pattern | UML symbol |
|--------------|---------|----------------|-------------|------------|
| Dependency | No (param/local) | No | function arg | dotted arrow |
| Association | Pointer/ref | No | raw ptr/ref | solid line |
| Aggregation | Pointer/ref | No (shared) | raw ptr | hollow diamond |
| Composition | Value member | Yes (exclusive) | value/unique_ptr | filled diamond |
| Inheritance | - (is-a) | - | `: public` | hollow triangle |

### Complete Class Diagram Example

```mermaid
classDiagram
    class Customer {
        -string name
        -string email
        +placeOrder() void
    }
    class Order {
        -int id
        -double total
        +addItem(item) void
        +calculate() double
    }
    class Address {
        -string street
        -string city
    }
    class OrderItem {
        -int quantity
    }
    class Product {
        -string name
        -double price
    }

    Customer "1" --> "1..*" Order : places
    Customer o-- Address : lives at
    Order *-- OrderItem : contains
    OrderItem --> Product : references
```

```
  Relationships:
  - Customer ──▶ Order         (association: places orders, 1 to many)
  - Customer ◇── Address       (aggregation: address outlives customer)
  - Order ◆──── OrderItem      (composition: items die with order)
  - OrderItem ──▶ Product      (association: references product)
```

### Real-world example combining all four

```cpp
#include <iostream>
#include <vector>
#include <memory>
#include <string>
using namespace std;

class Database {                                     // dependency target
public:
    void query(const string& sql) { cout << "DB: " << sql << endl; }
};

class Logger {
public:
    void log(const string& msg) { cout << "[LOG] " << msg << endl; }
};

class OrderItem {                                    // composition target
public:
    string name;
    OrderItem(string n) : name(n) {}
};

class Order {
private:
    vector<OrderItem> items;                         // composition - owns items
public:
    void addItem(const string& i) { items.push_back(OrderItem(i)); }
    void show() const {
        cout << "Order items:";
        for (auto& i : items) cout << " " << i.name;
        cout << endl;
    }
};

class Customer {                                     // aggregation target
public:
    string name;
    Customer(string n) : name(n) {}
};

class ShoppingService {
private:
    Logger& logger;             // association (knows, doesn't own)
    Customer* customer;         // aggregation (weak has-a)

public:
    ShoppingService(Logger& l, Customer* c) : logger(l), customer(c) {}

    void checkout(Order& order, Database& db) {      // dependencies (params)
        order.show();
        logger.log(customer->name + " checked out");
        db.query("INSERT INTO orders ...");          // uses db, doesn't store it
    }
};

int main() {
    Logger logger;                       // independent
    Customer alice("Alice");             // independent
    ShoppingService service(logger, &alice);

    Order order;                         // owns its OrderItems
    order.addItem("Laptop");
    order.addItem("Mouse");

    Database db;
    service.checkout(order, db);
    // Order items: Laptop Mouse
    // [LOG] Alice checked out
    // DB: INSERT INTO orders ...
    return 0;
}
```

```mermaid
classDiagram
    class ShoppingService {
        -Logger& logger
        -Customer* customer
        +checkout(order, db) void
    }
    class Database {
        +query(sql) void
    }
    class Logger {
        +log(msg) void
    }
    class Order {
        -List items
        +addItem(i) void
    }
    class OrderItem {
        +string name
    }
    class Customer {
        +string name
    }

    %% Each arrow maps 1:1 to the C++ code above
    ShoppingService ..> Database : depends (checkout parameter)
    ShoppingService ..> Order : depends (checkout parameter)
    ShoppingService --> Logger : associates (Logger& reference member)
    ShoppingService o-- Customer : aggregates (Customer* pointer member)
    Order *-- OrderItem : composes (vector<OrderItem> value member)
```

---

## Use Case Diagrams

**Purpose**: Show what the system does (use cases) and who interacts with it (actors). Used for requirements gathering — answers "what should the system do?"

> **Note**: Mermaid doesn't support use case diagrams natively, so they're rendered with flowcharts — actors as nodes, system boundary as a subgraph, `«include»`/`«extend»` as labeled edges. The UML meaning is identical.

### Core Notation

```mermaid
flowchart TD
    subgraph System["System Boundary"]
        Login["Login (use case)"]
        Register["Register (use case)"]
        PlaceOrder["Place Order (use case)"]
    end

    Customer[("Customer (actor)")] --> Login
    Customer --> Register
    Customer --> PlaceOrder

    Login -. include .-> Register
    PlaceOrder -. extend .-> Register
```

**Legend**:
- **Actor** — stick figure / labeled node (person, system, device)
- **Use case** — ellipse/rounded node inside the system boundary
- **Association** — solid line actor ↔ use case
- **«include»** — mandatory sub-flow (dashed arrow)
- **«extend»** — optional sub-flow (dashed arrow)

### Example: Online Shopping System

```mermaid
flowchart TD
    subgraph OS["Online Shopping System"]
        Browse["Browse Catalog"]
        Search["Search Products"]
        Place["Place Order"]
        Pay["Make Payment"]
        Track["Track Order"]
        Coupon["Apply Coupon"]

        Place -. include .-> Pay
        Place -. extend .-> Coupon
        Browse --> Search
    end

    Customer[("Customer")] --> Browse
    Customer --> Place
    Customer --> Track
    Admin[("Admin")] --> Track
```

### Relationships in Use Case Diagrams

| Relationship | Symbol | Meaning | Example |
|--------------|--------|---------|---------|
| **Association** | Solid line | Actor participates in use case | Customer ── Browse Catalog |
| **Include** | `«include»` dashed arrow | Mandatory sub-flow | Place Order «include» Make Payment |
| **Extend** | `«extend»` dashed arrow | Optional sub-flow | Place Order «extend» Apply Coupon |
| **Generalization** | Hollow triangle | Actor/use case inheritance | Guest → Customer (actor hierarchy) |

**Key rules**:
- **Include**: the base use case *cannot complete* without the included one
- **Extend**: the extension runs *only under certain conditions* (optional)
- Actor generalization: a `Customer` actor inherits all use cases of `Guest` actor

### How to read: "Place Order" walkthrough

```mermaid
flowchart LR
    C[("Customer")] --> P["Place Order"]
    P -. «include» .-> M["Make Payment (mandatory - must pay)"]
    P -. «extend» .-> CP["Apply Coupon (optional - only if coupon entered)"]
    P --> T["Track Order (after placing)"]
```

---

## Sequence Diagrams

**Purpose**: Show **message flow over time** between objects. Answers "how does this interaction happen step by step?"

### Core Notation

```mermaid
sequenceDiagram
    participant Client
    participant Server

    Client->>Server: request()
    activate Server
    Server-->>Client: return response
    deactivate Server
```

**Building blocks**:

| Element | Symbol | Meaning |
|---------|--------|---------|
| **Lifeline** | Dashed vertical line | Object's existence over time |
| **Activation** | Thin rectangle on lifeline | Object is executing |
| **Synchronous call** | Solid arrow `->>` | Caller waits for response |
| **Async call** | Solid arrow with `>>` | Fire and forget |
| **Return message** | Dashed arrow `-->>` | Result passed back |
| **Self call** | `participant->>participant` | Object calls its own method |
| **Alt frame** | `alt`/`else` blocks | Conditional branches (if/else) |
| **Loop frame** | `loop` block | Repeated messages |

### Example: ATM Withdrawal Sequence

```mermaid
sequenceDiagram
    participant C as Customer
    participant A as ATM
    participant B as Bank
    participant Acc as Account

    C->>A: insertCard()
    A->>B: verifyCard()
    B->>Acc: checkPin()
    Acc-->>B: valid: true
    B-->>A: cardVerified()
    C->>A: enterAmount(100)
    A->>B: withdraw(100)
    B->>Acc: debit(100)
    Acc-->>B: balance: 900
    B-->>A: success
    A-->>C: cash: $100
```

### Alt (Conditional) and Loop Frames

```mermaid
sequenceDiagram
    participant C as Customer
    participant A as ATM

    loop For each withdrawal attempt (max 3)
        C->>A: enterAmount(amount)
        alt balance >= amount
            A->>C: dispenseCash()
        else balance < amount
            A->>C: showError("Insufficient funds")
        end
    end
```

### Example: Login Flow with Alt

```mermaid
sequenceDiagram
    participant U as User
    participant Auth as Auth Service
    participant DB as Database

    U->>Auth: login(username, password)
    Auth->>DB: query(username)
    DB-->>Auth: user + password hash

    alt valid credentials
        Auth-->>U: sessionToken (200 OK)
    else invalid credentials
        Auth-->>U: error 401 Unauthorized
    end
```

### How to draw a sequence diagram (checklist)

1. Identify the **participants** (objects) — put them as lifelines at the top
2. Identify the **trigger** — the first message
3. Trace the **flow** — each method call is a solid arrow
4. Mark **returns** — dashed arrows back
5. Show **conditionals** with `alt` frames, **repetition** with `loop` frames
6. Show **activations** — who is busy during each call

---

## Cheat Sheet

### Class Diagram Quick Reference

```mermaid
classDiagram
    class Example {
        +string publicAttr
        -int privateAttr
        #bool protectedAttr
        +void method()
    }
```

```
  Visibility: + public, - private, # protected, ~ package
  Abstract methods:  method()*  or  <<abstract>> stereotype
  Interface:         <<interface>> stereotype

  Relationships (weakest → strongest):
  ..>  dotted arrow      dependency (uses)
  -->  solid line        association (knows)
  o--  hollow diamond    aggregation (has-a, weak)
  *--  filled diamond    composition (has-a, strong)
  <|-- hollow triangle   inheritance (is-a)

  Multiplicity:  "1", "0..1", "*", "1..*", "0..*"
```

### Use Case Diagram Quick Reference

```
  Actor (stick figure) ── association ──▶ Use Case (ellipse)
  «include» = mandatory sub-flow
  «extend»  = optional sub-flow
  System boundary = subgraph around use cases
```

### Sequence Diagram Quick Reference

```mermaid
sequenceDiagram
    participant A as Actor A
    participant B as Actor B

    A->>B: synchronous call (solid arrow)
    B-->>A: return (dashed arrow)
```

```
  Lifeline:     participant keyword
  Activation:   activate / deactivate
  Call:         -> or ->>  (synchronous)
  Async:        -) or -->) (fire-and-forget)
  Return:       -->>  (dashed)
  Conditional:  alt [condition] ... else ... end
  Repetition:   loop [times] ... end
```

### Common Interview Questions

1. **Difference between aggregation and composition?** Ownership. Composition = strong (part dies with whole). Aggregation = weak (part outlives whole).

2. **Difference between association and dependency?** Persistence. Association = lasting member relationship. Dependency = temporary use (parameter/local).

3. **What does `«include»` vs `«extend»` mean?** Include = mandatory sub-flow. Extend = optional, conditional sub-flow.

4. **When to use a sequence diagram?** When you need to show the order of interactions between objects — API flows, request handling, use case implementation.

5. **What's in a class diagram?** Classes (name, attributes, methods with visibility), relationships (dependency, association, aggregation, composition, inheritance), multiplicity.

---

*Last Updated: July 2026*
