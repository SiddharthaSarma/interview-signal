# OOP & Design Patterns

## Table of Contents
1. [OOP Fundamentals](#oop-fundamentals)
2. [The Four Pillars](#the-four-pillars)
3. [Advanced OOP Concepts](#advanced-oop-concepts)
4. [Clean Code Principles](#clean-code-principles)
5. [Design Patterns](#design-patterns)
   - [Creational Patterns](#creational-patterns)
   - [Structural Patterns](#structural-patterns)
   - [Behavioral Patterns](#behavioral-patterns)
6. [Interview Questions](#interview-questions)
7. [Cheat Sheet](#cheat-sheet)

---

> **📐 SOLID Principles**: The five SOLID principles (SRP, Open/Closed, Liskov Substitution, Interface Segregation, Dependency Inversion) with C++/Python examples are now covered in a dedicated guide → **[SOLID Principles](solid-principles.md)**

> **🏗️ See them applied**: Worked machine-coding designs that put these patterns to use — Parking Lot, Rate Limiter, Splitwise, plus rapid sketches — live in → **[LLD Machine Coding Problems](lld-problems.md)**

## OOP Fundamentals

### What is OOP?
Object-Oriented Programming is a paradigm that organizes code around **objects** (data + behavior) rather than functions and logic. It models real-world entities.

```mermaid
flowchart LR
    subgraph Procedural
        A1["data"] --> F1["function"]
        A2["data"] --> F2["function"]
        A3["data"] --> F3["function"]
    end
    subgraph OOP
        O1["Object: data + behavior bundled together"]
    end
    Procedural -- "data separated from functions" --> OOP
```

### Class vs Object

```mermaid
classDiagram
    class Car {
        -string brand
        -int speed
        +drive() void
        +brake() void
    }
    class car1 {
        -brand = "Tesla"
        -speed = 100
    }
    class car2 {
        -brand = "BMW"
        -speed = 80
    }
    Car <.. car1 : creates
    Car <.. car2 : creates
```

**Class** = blueprint/template. **Object** = an instance of the class.

### Core Terminology

| Term | Definition | Example |
|------|-----------|---------|
| **Class** | Blueprint defining data and behavior | `class Car { ... }` |
| **Object** | Instance of a class | `Car myCar;` |
| **Attribute** | Data stored in an object | `brand`, `speed` |
| **Method** | Function that operates on object data | `drive()`, `brake()` |
| **Constructor** | Special method called on object creation | `Car(string b)` |
| **Destructor** | Called when object is destroyed | `~Car()` |
| **This** | Pointer to current object | `this->speed` |
| **Encapsulation** | Bundle data + hide it | `private:` members |
| **Abstraction** | Hide complexity, expose essentials | `drive()` hides engine internals |
| **Inheritance** | Child class gets parent's members | `ElectricCar : public Car` |
| **Polymorphism** | Same interface, different behavior | `drive()` behaves differently per type |

---

## The Four Pillars

### 1. Encapsulation

**Definition**: Bundling data with the methods that operate on it, and **restricting direct access** to internal state. Use `private` data + `public` getters/setters.

**C++**
```cpp
#include <iostream>
#include <string>
using namespace std;

class BankAccount {
private:                                    // hidden from outside
    string owner;
    double balance;
    int pin;

    bool verifyPin(int input) const {        // internal helper
        return input == pin;
    }

public:                                     // public interface
    BankAccount(string o, double b, int p)
        : owner(o), balance(b), pin(p) {}

    // Getter - read access with control
    double getBalance(int inputPin) const {
        if (verifyPin(inputPin)) return balance;
        return -1;  // unauthorized
    }

    // Setter - write access with validation
    void deposit(double amount) {
        if (amount > 0) {
            balance += amount;
            cout << "Deposited " << amount << endl;
        }
    }

    bool withdraw(double amount, int inputPin) {
        if (!verifyPin(inputPin)) return false;
        if (amount <= balance) {
            balance -= amount;
            return true;
        }
        return false;
    }
};

int main() {
    BankAccount acc("Alice", 1000.0, 1234);
    acc.deposit(500);
    // acc.balance = 99999;  // ERROR: balance is private
    // acc.verifyPin(1234);  // ERROR: verifyPin is private
    cout << "Balance: " << acc.getBalance(1234) << endl;  // 1500
    return 0;
}
```

**Python**
```python
class BankAccount:
    def __init__(self, owner: str, balance: float, pin: int):
        self.owner = owner
        self._balance = balance          # "protected" by convention
        self.__pin = pin                 # name-mangled → harder to access

    def _verify_pin(self, pin: int) -> bool:   # internal helper
        return pin == self.__pin

    # Getter - read access with control
    def get_balance(self, pin: int) -> float:
        if self._verify_pin(pin):
            return self._balance
        return -1.0                      # unauthorized

    # Setter - write access with validation
    def deposit(self, amount: float) -> None:
        if amount > 0:
            self._balance += amount
            print(f"Deposited {amount}")

    def withdraw(self, amount: float, pin: int) -> bool:
        if not self._verify_pin(pin):
            return False
        if amount <= self._balance:
            self._balance -= amount
            return True
        return False


acc = BankAccount("Alice", 1000.0, 1234)
acc.deposit(500)
# acc._balance = 99999   # works but violates convention (single underscore)
# acc.__pin              # AttributeError - name mangled to _BankAccount__pin
print(f"Balance: {acc.get_balance(1234)}")   # 1500.0
```

**Python note**: No `private` keyword — single `_` is a convention ("protected"), double `__` triggers **name mangling** (`_BankAccount__pin`), which discourages (not forbids) external access. Both are still reachable by a determined caller; encapsulation in Python is a contract, not a compiler guarantee.

**Why it matters**: Protects data integrity, allows validation, hides implementation details.

### 2. Abstraction

**Definition**: Exposing only essential features while hiding complex implementation. Achieved via abstract classes / interfaces.

**C++**
```cpp
#include <iostream>
using namespace std;

// Abstract class - has at least one pure virtual function
class Shape {
public:
    // Pure virtual function - makes class abstract
    virtual double area() const = 0;
    virtual void draw() const = 0;

    // Concrete method shared by all shapes
    void printArea() const {
        cout << "Area: " << area() << endl;
    }

    virtual ~Shape() {}  // virtual destructor for polymorphic deletion
};

class Circle : public Shape {
    double radius;
public:
    Circle(double r) : radius(r) {}
    double area() const override { return 3.14159 * radius * radius; }
    void draw() const override { cout << "Drawing circle" << endl; }
};

class Rectangle : public Shape {
    double w, h;
public:
    Rectangle(double width, double height) : w(width), h(height) {}
    double area() const override { return w * h; }
    void draw() const override { cout << "Drawing rectangle" << endl; }
};

int main() {
    // Shape s;  // ERROR: cannot instantiate abstract class

    Shape* shapes[] = { new Circle(5), new Rectangle(4, 6) };
    for (Shape* s : shapes) {
        s->draw();          // calls correct implementation
        s->printArea();
    }
    // Drawing circle
    // Area: 78.5398
    // Drawing rectangle
    // Area: 24

    for (Shape* s : shapes) delete s;  // virtual destructor handles cleanup
    return 0;
}
```

**Python**
```python
from abc import ABC, abstractmethod

# Abstract class - inherits ABC, has at least one abstractmethod
class Shape(ABC):
    @abstractmethod
    def area(self) -> float:
        """Abstract method - derived classes MUST implement it."""

    @abstractmethod
    def draw(self) -> None:
        """Abstract method."""

    # Concrete method shared by all shapes
    def print_area(self) -> None:
        print(f"Area: {self.area()}")


class Circle(Shape):
    def __init__(self, radius: float):
        self.radius = radius

    def area(self) -> float:
        return 3.14159 * self.radius * self.radius

    def draw(self) -> None:
        print("Drawing circle")


class Rectangle(Shape):
    def __init__(self, width: float, height: float):
        self.width = width
        self.height = height

    def area(self) -> float:
        return self.width * self.height

    def draw(self) -> None:
        print("Drawing rectangle")


# s = Shape()  # TypeError: Can't instantiate abstract class Shape
shapes = [Circle(5), Rectangle(4, 6)]
for s in shapes:
    s.draw()          # calls correct implementation
    s.print_area()
# Drawing circle
# Area: 78.5398
# Drawing rectangle
# Area: 24
```

**Python note**: `ABC` + `@abstractmethod` mirrors C++ pure virtual functions. Python also has **duck typing** — any class with the right methods is treated as a `Shape`, even without inheriting from it.

**Why it matters**: Simplifies client code, enables polymorphic behavior, decouples interface from implementation.

### 3. Inheritance

**Definition**: Creating a new class (derived/child) from an existing class (base/parent), reusing and extending its members.

**C++**
```cpp
#include <iostream>
#include <string>
using namespace std;

// Base class
class Animal {
protected:                      // accessible to derived classes
    string name;
    int age;

public:
    Animal(string n, int a) : name(n), age(a) {}

    void eat() { cout << name << " is eating" << endl; }
    void sleep() { cout << name << " is sleeping" << endl; }

    virtual void makeSound() const {   // virtual = can be overridden
        cout << name << " makes a sound" << endl;
    }

    virtual ~Animal() {}   // virtual destructor - class has virtual functions
};

// Derived class
class Dog : public Animal {
private:
    string breed;

public:
    Dog(string n, int a, string b) : Animal(n, a), breed(b) {}

    // Override parent's method
    void makeSound() const override {
        cout << name << " barks: Woof!" << endl;
    }

    // New method specific to Dog
    void fetch() { cout << name << " fetches the ball" << endl; }
};

// Another derived class
class Cat : public Animal {
public:
    Cat(string n, int a) : Animal(n, a) {}

    void makeSound() const override {
        cout << name << " meows: Meow!" << endl;
    }
};

int main() {
    Dog dog("Rex", 3, "Labrador");
    Cat cat("Whiskers", 2);

    dog.eat();            // inherited from Animal
    dog.makeSound();      // overridden: barks
    dog.fetch();          // Dog-specific

    cat.makeSound();      // overridden: meows

    // Polymorphic behavior via base pointer
    Animal* animals[] = { &dog, &cat };
    for (Animal* a : animals) {
        a->makeSound();   // calls correct version at runtime
    }
    return 0;
}
```

**Python**
```python
# Base class
class Animal:
    def __init__(self, name: str, age: int):
        self.name = name            # "protected" by convention
        self.age = age

    def eat(self) -> None:
        print(f"{self.name} is eating")

    def sleep(self) -> None:
        print(f"{self.name} is sleeping")

    # Overridable method - no virtual keyword needed
    def make_sound(self) -> None:
        print(f"{self.name} makes a sound")


# Derived class
class Dog(Animal):
    def __init__(self, name: str, age: int, breed: str):
        super().__init__(name, age)   # call parent constructor
        self.breed = breed

    # Override parent's method
    def make_sound(self) -> None:
        print(f"{self.name} barks: Woof!")

    # New method specific to Dog
    def fetch(self) -> None:
        print(f"{self.name} fetches the ball")


# Another derived class
class Cat(Animal):
    def make_sound(self) -> None:
        print(f"{self.name} meows: Meow!")


dog = Dog("Rex", 3, "Labrador")
cat = Cat("Whiskers", 2)

dog.eat()           # inherited from Animal
dog.make_sound()    # overridden: barks
dog.fetch()         # Dog-specific

cat.make_sound()    # overridden: meows

# Polymorphic behavior - Python dispatches at runtime
for a in (dog, cat):
    a.make_sound()  # calls correct version at runtime
```

**Python note**: Everything is virtual — overriding is just redefining the method. `super().__init__()` is required to initialize the parent (no automatic constructor chaining like C++).

### Access Specifiers

```
                    | Same Class | Derived Class | Outside
  ──────────────────┼────────────┼───────────────┼────────
  private           │    ✓       │      ✗        │    ✗
  protected         │    ✓       │      ✓        │    ✗
  public            │    ✓       │      ✓        │    ✓
```

### Inheritance Types

**C++**
```cpp
class A { public: int x; protected: int y; private: int z; };

class B : public A {};      // x: public, y: protected
class C : protected A {};   // x: public→protected, y: protected
class D : private A {};     // x: public→private, y: protected→private
```

**Python**
```python
class A:
    def __init__(self):
        self.x = 1     # public
        self._y = 2    # "protected" (convention)
        self.__z = 3   # "private" (name-mangled to _A__z)


class B(A):             # Python has ONE kind of inheritance: public-like
    pass                # x and _y accessible, __z mangled to _A__z
```

**Python note**: Python has no `public`/`protected`/`private` inheritance modes — all inheritance is "public". Access control is by naming convention only (`_y`, `__z`).

**Rule of thumb**: Always use `public` inheritance (represents "is-a" relationship).

### Is-a vs Has-a Relationships

**Two ways to relate classes**: inheritance (is-a) and composition (has-a). Knowing which to use is a classic interview question.

```mermaid
classDiagram
    class Animal
    class Dog
    class Cat
    class Car {
        -Engine engine
        -Wheel wheels
    }
    class Engine
    class Wheel

    Animal <|-- Dog : is-a
    Animal <|-- Cat : is-a
    Car *-- Engine : has-a (composition)
    Car *-- Wheel : has-a (composition)
```

**Is-a (inheritance)** — a derived class is a *specialized version* of the base:
- `Dog` **is-a** `Animal` → `class Dog(Animal)` in Python / `class Dog : public Animal` in C++
- Everything the base can do, the derived can do too (plus its own additions)
- Enables polymorphism: treat derived as base via base pointer/reference
- Creates tight coupling — changes to the base ripple into derived classes

**Has-a (composition/aggregation)** — a class *contains* other objects:
- `Car` **has-a** `Engine` → `self.engine = Engine()` / `Engine engine;` as a member
- The contained object doesn't know it's being contained
- Reuse functionality without inheriting its interface
- Creates loose coupling — swap the contained object freely

### Composition vs Aggregation

```mermaid
classDiagram
    class House {
        -Room room
    }
    class Room
    class School {
        -Person* students
    }
    class Person

    House *-- Room : composition (Room dies with House)
    School o-- Person : aggregation (Person outlives School)
```

| | Composition | Aggregation |
|---|---|---|
| Ownership | Strong - container owns it | Weak - container references it |
| Lifetime | Contained dies with container | Contained lives independently |
| C++ pattern | Value member or `unique_ptr` | `shared_ptr`, raw pointer, reference |
| Example | `Car` owns its `Engine` | `School` has `students` (they exist anyway) |

**C++**
```cpp
#include <iostream>
#include <memory>
#include <vector>
using namespace std;

class Engine {
public:
    Engine() { cout << "Engine created" << endl; }
    ~Engine() { cout << "Engine destroyed" << endl; }
    void start() { cout << "Engine running" << endl; }
};

class Wheel {};

// Composition - Car OWNS its Engine (dies with the car)
class Car {
private:
    Engine engine;              // value member: lifetime tied to Car
    vector<Wheel> wheels;       // also owned
public:
    void drive() { engine.start(); }
};
// When Car is destroyed → Engine destructor runs automatically

// Aggregation - Person is independent of School
class Person {
public:
    string name;
    Person(string n) : name(n) {}
};

class School {
private:
    vector<Person*> students;   // references only - does NOT own
public:
    void addStudent(Person* p) { students.push_back(p); }
};
// School destroyed → students still alive (they're owned elsewhere)
```

**Python**
```python
class Engine:
    def __init__(self):
        print("Engine created")

    def __del__(self):
        print("Engine destroyed")

    def start(self) -> None:
        print("Engine running")


class Wheel:
    pass


# Composition - Car OWNS its Engine (dies with the car)
class Car:
    def __init__(self):
        self.engine = Engine()   # attribute: lifetime tied to Car
        self.wheels = [Wheel() for _ in range(4)]

    def drive(self) -> None:
        self.engine.start()


# Aggregation - Person is independent of School
class Person:
    def __init__(self, name: str):
        self.name = name


class School:
    def __init__(self):
        self.students = []       # references only - does NOT own

    def add_student(self, p: Person) -> None:
        self.students.append(p)


# When Car is garbage-collected → Engine's __del__ runs automatically
# School destroyed → students still alive (they're owned elsewhere)
```

**Python note**: No value/reference distinction for attributes — all objects are references. Ownership is determined by who *creates* and *holds* the object (composition) vs who merely *receives* a reference (aggregation). Python's garbage collector reclaims unreferenced objects; `__del__` is called then, but its timing is non-deterministic.

### Prefer Has-a over Is-a

```
  Why prefer composition:
  ✓ No fragile base-class coupling (base changes don't break you)
  ✓ More flexible - can swap the contained object at runtime
  ✓ Doesn't leak interface (only what you expose)
  ✓ Easier to test - inject dependencies
  ✗ Slightly more boilerplate (delegate methods)

  Is-a use only when you genuinely need polymorphism:
  ✓ Shape → Circle/Rectangle (draw via base pointer)
  ✓ Payment → CreditCard/PayPal (pay via base pointer)
```

**C++**
```cpp
// ❌ BAD: Using inheritance just for reuse
class Stack : public vector<int> {   // "Stack is-a vector"
public:
    void push(int v) { push_back(v); }
    int pop() { int t = back(); pop_back(); return t; }
    // Exposes ALL of vector's public interface - unsafe!
    // Users can insert/erase anywhere - breaks stack semantics
};

// ✅ GOOD: Use composition
class Stack {
private:
    vector<int> data;               // "Stack has-a vector"
public:
    void push(int v) { data.push_back(v); }
    int pop() { int t = data.back(); data.pop_back(); return t; }
    bool empty() const { return data.empty(); }
    // Only exposes stack operations - encapsulated
};
```

**Python**
```python
# ❌ BAD: Using inheritance just for reuse
class Stack(list):               # "Stack is-a list"
    def push(self, v):
        self.append(v)

    def pop(self):
        return super().pop()
    # Exposes ALL of list's interface - unsafe!
    # Users can insert/erase/sort anywhere - breaks stack semantics


# ✅ GOOD: Use composition
class Stack:
    def __init__(self):
        self._data = []          # "Stack has-a list"

    def push(self, v) -> None:
        self._data.append(v)

    def pop(self):
        return self._data.pop()

    def empty(self) -> bool:
        return len(self._data) == 0
    # Only exposes stack operations - encapsulated
```

**Python note**: Inheriting from built-ins like `list`/`dict` for reuse is the same anti-pattern — you leak the entire base interface. Composition (`self._data = []`) keeps the stack contract intact.

### Real-world is-a vs has-a pitfall

**Real-life is-a ≠ code is-a**: A square *is-a* rectangle in the real world, but `Square : public Rectangle` breaks the Liskov Substitution Principle (see the [SOLID Principles](solid-principles.md) guide) because Square can't honor Rectangle's independent width/height contract.

```
  Correct modeling:
  ┌────────────────────────────────────┐
  │  Shape (abstract base)            │
  │    ▲            ▲                 │
  │    │ is-a       │ is-a            │
  │  Rectangle    Square              │
  │  (has-a: w,h)  (has-a: side)      │
  └────────────────────────────────────┘
```

**Interview tip**: When asked "should X inherit from Y?", walk through the checklist — Is X really a subtype of Y (is-a)? Does the is-a hold for *behavior* (LSP), not just real-world language? If in doubt, prefer has-a.

> **📐 UML Diagrams**: Class relationships (dependency, association, aggregation, composition), class diagrams, use case diagrams, and sequence diagrams are now covered in a dedicated guide → **[UML Diagrams](uml-diagrams.md)**

### 4. Polymorphism

**Definition**: The ability of an object to take many forms. The same interface call behaves differently depending on the object type.

### Compile-time Polymorphism (Function/Operator Overloading)

**C++**
```cpp
#include <iostream>
using namespace std;

// Function overloading - same name, different parameters
int add(int a, int b) { return a + b; }
double add(double a, double b) { return a + b; }
int add(int a, int b, int c) { return a + b + c; }

// Operator overloading
class Vector2D {
public:
    int x, y;
    Vector2D(int x = 0, int y = 0) : x(x), y(y) {}

    Vector2D operator+(const Vector2D& other) const {
        return Vector2D(x + other.x, y + other.y);
    }

    bool operator==(const Vector2D& other) const {
        return x == other.x && y == other.y;
    }

    // Print operator
    friend ostream& operator<<(ostream& os, const Vector2D& v) {
        os << "(" << v.x << ", " << v.y << ")";
        return os;
    }
};

int main() {
    cout << add(2, 3) << endl;         // 5 (int)
    cout << add(2.5, 3.5) << endl;     // 6.0 (double)
    cout << add(1, 2, 3) << endl;      // 6 (3 params)

    Vector2D a(1, 2), b(3, 4);
    Vector2D c = a + b;                // uses operator+
    cout << c << endl;                 // (4, 6)
    return 0;
}
```

**Python**
```python
# Python has NO function overloading - the last definition wins.
# Use default arguments or *args/**kwargs instead.
def add(a, b, c=None):
    if c is None:
        return a + b
    return a + b + c


# Operator overloading via dunder methods
class Vector2D:
    def __init__(self, x: int = 0, y: int = 0):
        self.x = x
        self.y = y

    def __add__(self, other: "Vector2D") -> "Vector2D":
        return Vector2D(self.x + other.x, self.y + other.y)

    def __eq__(self, other: "Vector2D") -> bool:
        return self.x == other.x and self.y == other.y

    def __repr__(self) -> str:
        return f"({self.x}, {self.y})"


print(add(2, 3))          # 5
print(add(2.5, 3.5))      # 6.0 (Python handles both)
print(add(1, 2, 3))       # 6

a = Vector2D(1, 2)
b = Vector2D(3, 4)
c = a + b                 # uses __add__
print(c)                  # (4, 6)
```

**Python note**: No true compile-time overloading — no compiler. "Overloading" is simulated with default args, `*args`/`**kwargs`, or `functools.singledispatch`. Operator overloading uses dunder methods (`__add__`, `__eq__`, `__repr__` ≈ `<<`).

### Runtime Polymorphism (Virtual Functions)

**C++**
```cpp
#include <iostream>
#include <vector>
using namespace std;

class Payment {
public:
    virtual void pay(double amount) const {
        cout << "Paying $" << amount << endl;
    }
    virtual ~Payment() {}
};

class CreditCard : public Payment {
public:
    void pay(double amount) const override {
        cout << "Credit card charged $" << amount << endl;
    }
};

class PayPal : public Payment {
public:
    void pay(double amount) const override {
        cout << "PayPal transferred $" << amount << endl;
    }
};

class Crypto : public Payment {
public:
    void pay(double amount) const override {
        cout << "Bitcoin sent: $" << amount << endl;
    }
};

int main() {
    vector<Payment*> payments = { new CreditCard, new PayPal, new Crypto };

    for (Payment* p : payments) {
        p->pay(50.0);
        // Runtime decides which pay() to call
    }
    // Credit card charged $50
    // PayPal transferred $50
    // Bitcoin sent: $50

    for (Payment* p : payments) delete p;
    return 0;
}
```

**Python**
```python
class Payment:
    def pay(self, amount: float) -> None:
        print(f"Paying ${amount}")


class CreditCard(Payment):
    def pay(self, amount: float) -> None:
        print(f"Credit card charged ${amount}")


class PayPal(Payment):
    def pay(self, amount: float) -> None:
        print(f"PayPal transferred ${amount}")


class Crypto(Payment):
    def pay(self, amount: float) -> None:
        print(f"Bitcoin sent: ${amount}")


payments = [CreditCard(), PayPal(), Crypto()]

for p in payments:
    p.pay(50.0)
    # Runtime decides which pay() to call
# Credit card charged $50
# PayPal transferred $50
# Bitcoin sent: $50
```

**Python note**: All methods are virtual — runtime dispatch is automatic. No `virtual` keyword, no vtable to manage; Python resolves the method via the object's MRO (method resolution order) at call time.

### Virtual Functions Deep Dive

```mermaid
flowchart LR
    subgraph Without["Without virtual — static binding"]
        direction TB
        W1["Animal* a = new Dog"]
        W2["a->makeSound()"]
        W3["Calls Animal's version"]
        W4["Compile-time resolution"]
        W1 --> W2 --> W3 --> W4
    end
    subgraph With["With virtual — dynamic binding"]
        direction TB
        V1["Animal* a = new Dog"]
        V2["a->makeSound()"]
        V3["Calls Dog's version"]
        V4["Runtime resolution via vtable"]
        V1 --> V2 --> V3 --> V4
    end
```

| | Compile-time (Overloading) | Runtime (Overriding) |
|---|---------------------------|---------------------|
| Also called | Static binding | Dynamic binding |
| Resolved | At compile time | At runtime |
| Uses | Function/operator overloading | Virtual functions |
| Requires | Same name, different params | Same signature, virtual keyword |
| Speed | Faster | Slight overhead (vtable) |
| Flexibility | Less | More |

---

## Advanced OOP Concepts

### Virtual Destructors (Critical!)

**C++**
```cpp
#include <iostream>
using namespace std;

class Base {
public:
    // WITHOUT virtual destructor - memory leak!
    ~Base() { cout << "Base destroyed" << endl; }
    // virtual ~Base() { cout << "Base destroyed" << endl; }
};

class Derived : public Base {
public:
    ~Derived() { cout << "Derived destroyed" << endl; }
};

int main() {
    Base* ptr = new Derived();
    delete ptr;
    // Without virtual destructor: "Base destroyed" only
    // Derived's destructor NEVER runs → resource leak
    // With virtual destructor: "Derived destroyed" then "Base destroyed"
    return 0;
}
```

**Python**
```python
class Base:
    def __init__(self):
        pass

    def close(self) -> None:        # explicit cleanup hook
        print("Base cleanup")


class Derived(Base):
    def __init__(self):
        super().__init__()
        self._resource = open("/dev/null")   # some resource

    def close(self) -> None:
        print("Derived cleanup")    # MUST call parent's explicitly
        super().close()
        self._resource.close()


d = Derived()
d.close()
```

**Python note**: No destructor chain like C++ — Python's `__del__` is called by the garbage collector (non-deterministic timing) and only calls your code, not the parent's. The idiomatic pattern is the **context manager** (`with` statement → `__enter__`/`__exit__`), which guarantees cleanup at a known point, parent chain included.

```python
class ManagedFile:
    def __init__(self, path: str):
        self.path = path

    def __enter__(self):
        self.file = open(self.path)
        return self.file

    def __exit__(self, exc_type, exc_val, exc_tb):
        self.file.close()          # guaranteed, deterministic


# create the file so the example runs standalone
with open("/tmp/data.txt", "w") as f:
    f.write("hello")

with ManagedFile("/tmp/data.txt") as f:
    data = f.read()                # even on exception, file is closed
print(data)                        # hello
```

**Rule**: If a class has any virtual function, it MUST have a virtual destructor. In Python, prefer explicit cleanup (`close()`, `with`, `contextlib.closing`) over relying on `__del__`.

### Copy Constructor & Assignment

**C++**
```cpp
#include <iostream>
#include <cstring>
using namespace std;

class String {
private:
    char* data;
    int size;

public:
    // Constructor
    String(const char* str) {
        size = strlen(str);
        data = new char[size + 1];
        strcpy(data, str);
    }

    // Copy constructor - deep copy (prevent shallow copy bug!)
    String(const String& other) : size(other.size) {
        data = new char[size + 1];
        strcpy(data, other.data);
    }

    // Copy assignment operator
    String& operator=(const String& other) {
        if (this == &other) return *this;  // self-assignment check

        delete[] data;                      // free old memory
        size = other.size;
        data = new char[size + 1];
        strcpy(data, other.data);
        return *this;
    }

    // Destructor
    ~String() { delete[] data; }

    void print() const { cout << data << endl; }
};

int main() {
    String s1("Hello");
    String s2 = s1;     // copy constructor (deep copy)
    String s3("World");
    s3 = s1;            // copy assignment

    s1.print();  // Hello
    s2.print();  // Hello (independent copy)
    s3.print();  // Hello
    return 0;
}
```

**Python**
```python
class String:
    def __init__(self, data: str):
        self.data = list(data)     # store as mutable list to demo copy semantics

    # No copy constructor needed - Python assignment is by REFERENCE
    def __str__(self) -> str:
        return "".join(self.data)

    # Deep copy: use copy module when you need an independent copy
    def deep_copy(self):
        import copy
        return copy.deepcopy(self)


s1 = String("Hello")
s2 = s1                 # NO copy - same object (reference assignment!)
s2.data[0] = "J"
print(s1)               # "Jello" - s1 changed too!

s3 = String("World")
import copy
s4 = copy.deepcopy(s3)  # actual deep copy
s4.data[0] = "Z"
print(s3)               # World (independent)
print(s4)               # Zorld
```

**Python note**: C++ value semantics (copy on assignment) don't exist in Python — assignment always shares the object. The `copy` module gives you `copy.copy` (shallow) and `copy.deepcopy` (deep) when you need independence. This is a common interview gotcha: `list2 = list1` is NOT a copy.

### Rule of Three / Five / Zero

```
  Rule of Three: If you define any of these, define all three:
  - Destructor
  - Copy constructor
  - Copy assignment operator

  Rule of Five (C++11): Add move constructor and move assignment:
  - Move constructor  String(String&& other) noexcept
  - Move assignment   String& operator=(String&& other) noexcept

  Rule of Zero: If your class manages no resources (uses STL),
  don't define any of them - let the compiler handle it.
```

**Python equivalent**: The analog is "**Rule of `__enter__`/`__exit__`**" — for resource-owning classes, implement the context-manager protocol instead of relying on `__del__` (which is non-deterministic). For copy semantics, implement `__copy__` / `__deepcopy__` when default shallow copy isn't enough. Most classes need neither.

### Static Members

**C++**
```cpp
#include <iostream>
using namespace std;

class Counter {
private:
    static int totalObjects;      // shared across ALL instances
    int id;

public:
    Counter() { totalObjects++; id = totalObjects; }

    static int getTotal() {       // static method - no `this`
        return totalObjects;
    }

    int getId() const { return id; }
};

int Counter::totalObjects = 0;    // must define outside class

int main() {
    Counter c1, c2, c3;
    cout << Counter::getTotal() << endl;  // 3 (access via class)
    cout << c1.getId() << endl;           // 1
    cout << c3.getId() << endl;           // 3
    return 0;
}
```

**Python**
```python
class Counter:
    total_objects = 0              # class attribute - shared across instances

    def __init__(self):
        Counter.total_objects += 1
        self.id = Counter.total_objects

    @staticmethod
    def get_total() -> int:        # static method - no self/cls
        return Counter.total_objects

    def get_id(self) -> int:
        return self.id


c1, c2, c3 = Counter(), Counter(), Counter()
print(Counter.get_total())         # 3 (access via class)
print(c1.get_id())                 # 1
print(c3.get_id())                 # 3
```

**Python note**: Class attributes (`total_objects`) are shared, but you must reference them through the class (`Counter.total_objects`) — assigning `self.total_objects = x` creates an *instance* attribute that shadows the class one. Use `@staticmethod` for no-context methods, `@classmethod` (takes `cls`) when you need the class itself.

### Friend Functions

**C++**
```cpp
#include <iostream>
using namespace std;

class Box {
private:
    int length;

public:
    Box(int l) : length(l) {}

    // Friend function can access private members
    friend Box operator+(const Box& a, const Box& b);
    friend ostream& operator<<(ostream& os, const Box& b);
};

Box operator+(const Box& a, const Box& b) {
    return Box(a.length + b.length);
}

ostream& operator<<(ostream& os, const Box& b) {
    os << "Box(" << b.length << ")";
    return os;
}

int main() {
    Box b1(10), b2(20);
    Box b3 = b1 + b2;
    cout << b3 << endl;  // Box(30)
    return 0;
}
```

**Python**
```python
class Box:
    def __init__(self, length: int):
        self._length = length

    # No "friend" keyword - implement operators via dunder methods
    def __add__(self, other: "Box") -> "Box":
        return Box(self._length + other._length)

    def __repr__(self) -> str:
        return f"Box({self._length})"


b1, b2 = Box(10), Box(20)
b3 = b1 + b2            # calls __add__
print(b3)               # Box(30)
```

**Python note**: No `friend` keyword. Operator overloading is done inside the class with dunder methods (`__add__`, `__repr__`), so "friendship" isn't needed — if you need access to "private" internals of another object, you use its `_name` convention (or define `__getattr__`). Python's philosophy: "we're all consenting adults here."

---

## Clean Code Principles

### Overview

```
  DRY    - Don't Repeat Yourself
  KISS   - Keep It Simple, Stupid
  YAGNI  - You Ain't Gonna Need It
  LoD    - Law of Demeter (don't talk to strangers)
  Cohesion    - how closely related things are grouped together
  Coupling    - how much one module depends on another
```

### DRY - Don't Repeat Yourself

**Principle**: Every piece of knowledge should have a single, unambiguous representation in the system. No duplicate code/logic.

```cpp
// ❌ BAD: Duplicated logic everywhere
class OrderService {
public:
    double applyDiscount(double total, double discount) {
        if (discount > 0 && discount <= 0.3) {      // validation repeated
            return total * (1 - discount);
        }
        throw invalid_argument("Invalid discount");
    }
};

class CheckoutService {
public:
    double finalPrice(double total, double discount) {
        if (discount > 0 && discount <= 0.3) {      // same validation copied
            return total * (1 - discount) + 5.0;    // shipping
        }
        throw invalid_argument("Invalid discount");
    }
};

// ✅ GOOD: Single source of truth
class Discount {
public:
    static double apply(double total, double discount) {
        if (discount < 0 || discount > 0.3) {
            throw invalid_argument("Invalid discount");
        }
        return total * (1 - discount);
    }
};

class OrderService {
public:
    double applyDiscount(double total, double discount) {
        return Discount::apply(total, discount);     // reuse
    }
};

class CheckoutService {
public:
    double finalPrice(double total, double discount) {
        return Discount::apply(total, discount) + 5.0;  // reuse
    }
};
```

**Caveat**: Don't over-apply DRY. If two pieces of code *look* similar but change for different reasons, they're not actually duplicates (this is "premature abstraction").

### KISS - Keep It Simple, Stupid

**Principle**: The simplest solution that works is the best. Complexity should be justified, never added for its own sake.

```cpp
// ❌ BAD: Overly clever and complex
bool isEven(int n) {
    return (n & 1) == 0 ? true : false;   // unnecessary ternary
}

int dayOfWeek(int year, int month, int day) {
    // Zeller's congruence - correct but needlessly complex for this use
    int m = (month + 9) % 12;
    int y = year - m / 10;
    return (y + y / 4 - y / 100 + y / 400 + (m * 13 + 8) / 5 + day) % 7;
}

// ✅ GOOD: Simple, readable, obvious
bool isEven(int n) {
    return n % 2 == 0;
}

// Simple lookup is easier to understand than a formula
int dayOfWeek(int year, int month, int day) {
    // just use std::chrono or a lookup table - keep it simple
    return 0;
}
```

**Signs of KISS violation**: Deeply nested conditionals, clever one-liners, unnecessary abstractions, speculative generality.

### YAGNI - You Ain't Gonna Need It

**Principle**: Don't implement features you don't need right now. Build for today's requirements, not imagined future ones.

```cpp
// ❌ BAD: Building for hypothetical future requirements
class User {
public:
    string name;
    string email;
    string phone;
    string address;
    vector<User> friends;          // not needed yet
    vector<Post> posts;            // not needed yet
    vector<Message> messages;      // not needed yet
    EncryptionEngine* encryptor;   // over-engineered security
    AuditLogger* logger;           // auditing not required

    void exportToCSV() { /* ... */ }
    void exportToJSON() { /* ... */ }
    void exportToXML() { /* ... */ }   // nobody asked for XML!
    void syncWithCloud() { /* ... */ }
};

// ✅ GOOD: Only what's needed NOW
class User {
public:
    string name;
    string email;
};
```

**When YAGNI applies**: You're unsure if a feature will be used → don't build it. Requirements change constantly; code you write today may not match tomorrow's needs.

### Law of Demeter (Principle of Least Knowledge)

**Principle**: An object should only talk to its **immediate** dependencies, not their dependencies' dependencies. "Don't talk to strangers."

```cpp
#include <iostream>
using namespace std;

// ❌ BAD: "Train wreck" - reaching through objects
class Wallet {
public:
    double getCash() { return 100.0; }
};

class Person {
public:
    Wallet wallet;
    Wallet* getWallet() { return &wallet; }
};

class Store {
public:
    void charge(Person* p, double amount) {
        // Violates LoD: Store reaches through Person to Wallet
        p->getWallet()->getCash();
        // ... and would break if Person's internals change
    }
};

// ✅ GOOD: Ask for what you need, let the object handle itself
class Wallet {
public:
    double getCash() { return 100.0; }
    bool pay(double amount) {
        if (getCash() >= amount) {
            cout << "Paid " << amount << endl;
            return true;
        }
        return false;
    }
};

class Person {
public:
    Wallet wallet;
    bool pay(double amount) { return wallet.pay(amount); }  // friend/own
};

class Store {
public:
    void charge(Person* p, double amount) {
        p->pay(amount);   // only talks to Person (its direct dependency)
    }
};
```

**Allowed calls** (from method M of object O):
- O's own methods
- Objects passed as parameters to M
- Objects O creates itself
- O's direct component/field objects

**Why**: Reduces coupling - changes deep inside one class don't ripple through the system.

### Coupling

**Definition**: How much one module/class depends on other modules. **Low coupling is good** - modules should be independent.

```mermaid
flowchart LR
    subgraph Tight["Tight Coupling (BAD)"]
        T1["OrderService"] -- "hard-wired" --> T2["PaymentAPI"]
        T1 --> T3["DB class"]
        T1 --> T4["Logger"]
    end
    subgraph Loose["Loose Coupling (GOOD)"]
        L1["OrderService"] --> L0["Interface"]
        L0 --> L2["StripeImpl"]
        L0 --> L3["PayPalImpl"]
    end
```

```cpp
// ❌ TIGHT coupling - depends on concrete classes
class OrderProcessor {
    MySqlDatabase db;           // hard-wired to MySQL
    SmtpEmailSender email;      // hard-wired to SMTP
    FileLogger logger;          // hard-wired to file logging

public:
    void process() {
        db.save();
        email.send();
        logger.log();
    }
};

// ✅ LOOSE coupling - depends on interfaces (see DIP)
class Database { public: virtual void save() = 0; };
class EmailSender { public: virtual void send() = 0; };
class Logger { public: virtual void log() = 0; };

class OrderProcessor {
    Database& db;           // any database implementation
    EmailSender& email;     // any email implementation
    Logger& logger;         // any logger implementation

public:
    OrderProcessor(Database& d, EmailSender& e, Logger& l)
        : db(d), email(e), logger(l) {}

    void process() {
        db.save();
        email.send();
        logger.log();
    }
};
```

**How to reduce coupling**:
- Use interfaces (Dependency Inversion)
- Pass dependencies via constructor (Dependency Injection)
- Avoid global state / singletons
- Keep classes focused (SRP)

### Cohesion

**Definition**: How closely related the responsibilities of a single module are. **High cohesion is good** - a class should do one thing well.

```mermaid
classDiagram
    class Utility {
        +sendEmail() void
        +calcTax() double
        +drawUI() void
        +connectDB() void
        +convertPDF() void
    }
    class EmailService {
        +send() void
        +validate() bool
        +format() string
    }
    class TaxCalculator {
        +compute() double
    }
    class UiRenderer {
        +renderUI() void
    }

    Utility : Low cohesion - unrelated things in one class
    EmailService : High cohesion - related methods together
    TaxCalculator : High cohesion - one responsibility
```
```

```cpp
// ❌ LOW cohesion - "god class" doing everything
class SuperClass {
public:
    void sendEmail() { /* email */ }
    void calculateSalary() { /* payroll */ }
    void renderUI() { /* UI */ }
    void connectDatabase() { /* DB */ }
    void processPayment() { /* payment */ }
    void generateReport() { /* report */ }
};

// ✅ HIGH cohesion - each class has ONE clearly related purpose
class EmailService {
public:
    void sendEmail() { /* email only */ }
    void validateAddress() { /* email validation only */ }
};

class PayrollService {
public:
    void calculateSalary() { /* payroll only */ }
};

class UiRenderer {
public:
    void renderUI() { /* UI only */ }
};

class ReportGenerator {
public:
    void generateReport() { /* report only */ }
};
```

**Benefits of high cohesion**: Easier to understand, test, and maintain. A class with one responsibility has one reason to change (ties into SRP).

### Coupling vs Cohesion

```mermaid
flowchart LR
    subgraph Coupling["Coupling - between modules"]
        C1["High coupling = one change breaks others"]
        C2["Low coupling = clean minimal interfaces ✓"]
    end
    subgraph Cohesion["Cohesion - within a module"]
        H1["Low cohesion = one class does everything"]
        H2["High cohesion = related things stay together ✓"]
    end
    C2 --> IDEAL["Low Coupling + High Cohesion = Maintainable code"]
    H2 --> IDEAL
```

| | Coupling | Cohesion |
|---|----------|----------|
| Refers to | Between modules | Within a module |
| Good level | Low | High |
| Bad symptom | One change breaks others | One class does everything |
| Fixed by | Interfaces, DI | SRP, focused classes |
| Relationship | Loose coupling + high cohesion = ideal |

### Other Essential Clean Code Practices

**Meaningful names** - self-documenting code:
```cpp
// ❌ BAD
int d;              // elapsed time in days
double x;           // tax rate
vector<int> lst;    // list of ids

// ✅ GOOD
int elapsedDays;
double taxRate;
vector<int> userIds;
```

**Small functions that do one thing**:
```cpp
// ❌ BAD: function does too much
void processUser(User& u) {
    validate(u);
    if (u.isPremium()) {
        applyPremiumFeatures(u);
    } else {
        applyFreeFeatures(u);
    }
    updateStats(u);
    sendWelcomeEmail(u);
    logActivity(u);
    // ... 30 more lines of unrelated logic
}

// ✅ GOOD: one clear responsibility per function
bool isValidUser(const User& u) { /* ... */ }
void applyPlanFeatures(User& u) { /* ... */ }
void notifyNewUser(const User& u) { /* ... */ }
```

**Comment only the "why"**, not the "what":
```cpp
// ❌ BAD: states the obvious
// Increment i by 1
i++;

// ✅ GOOD: explains WHY
// Skip leap year when computing elapsed days
if (!isLeapYear(y)) days += 365;
```

---

## Design Patterns

### Pattern Categories

```mermaid
flowchart LR
    DP["Design Patterns"] --> C["Creational<br/>(how objects are created)"]
    DP --> S["Structural<br/>(how classes are composed)"]
    DP --> B["Behavioral<br/>(how objects communicate)"]

    C --> C1["Singleton"]
    C --> C2["Factory"]
    C --> C3["Builder"]
    C --> C4["Prototype"]

    S --> S1["Adapter"]
    S --> S2["Decorator"]
    S --> S3["Facade"]
    S --> S4["Composite"]
    S --> S5["Proxy"]

    B --> B1["Observer"]
    B --> B2["Strategy"]
    B --> B3["Iterator"]
    B --> B4["Command"]
    B --> B5["Template Method"]
    B --> B6["State"]
    B --> B7["Chain of Responsibility"]
```

---

## Creational Patterns

### 1. Singleton Pattern

**Purpose**: Ensure a class has exactly ONE instance, globally accessible.

**Use when**: Database connections, logging, configuration, thread pools.

### Approach 1: `std::once_flag` (Recommended)

**Why**: The naive `mutex` approach locks on EVERY call to `getInstance()`, even after the singleton exists. `std::call_once` guarantees the initialization runs exactly once and only pays the locking cost during the first call.

```cpp
#include <iostream>
#include <mutex>
using namespace std;

class Logger {
private:
    Logger() {}

    // Prevent copies
    Logger(const Logger&) = delete;
    Logger& operator=(const Logger&) = delete;

    static Logger* instance;
    static once_flag initFlag;

    static void init() {
        instance = new Logger();
    }

public:
    // Thread-safe - only the FIRST call pays the synchronization cost
    static Logger* getInstance() {
        call_once(initFlag, init);
        return instance;
    }

    void log(const string& message) {
        cout << "[LOG] " << message << endl;
    }
};

Logger* Logger::instance = nullptr;
once_flag Logger::initFlag;

int main() {
    Logger* logger1 = Logger::getInstance();
    Logger* logger2 = Logger::getInstance();

    cout << (logger1 == logger2) << endl;  // 1 (same instance)

    logger1->log("Application started");
    return 0;
}
```

### Approach 2: Meyers Singleton (C++11+ - Simplest & Best)

**Why**: Uses a **function-local static** — the C++11 standard guarantees thread-safe initialization of local statics. No locking code, no memory leak (destroyed at program exit), zero manual management.

```cpp
#include <iostream>
using namespace std;

class Logger {
private:
    Logger() {}

    // Prevent copies
    Logger(const Logger&) = delete;
    Logger& operator=(const Logger&) = delete;

public:
    // Magic static: initialized once, thread-safely, on first use
    static Logger& getInstance() {
        static Logger instance;
        return instance;
    }

    void log(const string& message) {
        cout << "[LOG] " << message << endl;
    }
};

int main() {
    // Access by reference - no manual cleanup needed
    Logger& logger1 = Logger::getInstance();
    Logger& logger2 = Logger::getInstance();

    cout << (&logger1 == &logger2) << endl;  // 1 (same instance)

    logger1.log("Application started");
    return 0;
}
```

### Approach 3: Lambda-Factory (No `call_once` needed)

**Why**: For complex setup you don't need `call_once` at all — wrap the initialization in a lambda and let the static initialize from the factory result. Still thread-safe (C++11 static init guarantee), and you control exactly how the object is built.

```cpp
#include <iostream>
using namespace std;

class Logger {
private:
    Logger() {}
    // Prevent copies
    Logger(const Logger&) = delete;
    Logger& operator=(const Logger&) = delete;

public:
    static Logger& getInstance() {
        // Lambda factory: build & configure the singleton in one place
        static Logger instance = []() {
            Logger logger;
            // ... complex setup, dependency wiring, config loading ...
            return logger;
        }();
        return instance;
    }

    void log(const string& message) {
        cout << "[LOG] " << message << endl;
    }
};

int main() {
    Logger& logger = Logger::getInstance();
    logger.log("Application started");
    return 0;
}
```

### Approach 4: Explicit Init/Deinit (Controlled Lifetime)

**Why**: The downside of function-local statics (Meyers, lambda-factory) is that **destruction happens at program exit** — you can't control *when* the object dies. Static destructor ordering is also unpredictable, which breaks if the singleton depends on other statics (or other statics depend on it). Explicit `init()` / `deinit()` gives you deterministic lifetime control.

```cpp
#include <iostream>
using namespace std;

class Logger {
private:
    static Logger* instance;

    Logger() {}

    // Prevent copies
    Logger(const Logger&) = delete;
    Logger& operator=(const Logger&) = delete;

public:
    // Explicit initialization - call ONCE at program start
    static void init() {
        if (instance != nullptr) {
            throw runtime_error("Logger already initialized");
        }
        instance = new Logger();
        // ... allocate resources, open files, connect to sinks ...
    }

    // Explicit deinitialization - call at a KNOWN point
    static void deinit() {
        delete instance;         // runs destructor NOW, at a controlled time
        instance = nullptr;
        // ... release resources in a deterministic order ...
    }

    static Logger& get() {
        if (instance == nullptr) {
            throw runtime_error("Logger not initialized - call Logger::init() first");
        }
        return *instance;
    }

    void log(const string& message) {
        cout << "[LOG] " << message << endl;
    }
};

Logger* Logger::instance = nullptr;

int main() {
    Logger::init();          // explicit start
    Logger::get().log("Application started");
    Logger::get().log("Working...");
    Logger::deinit();        // explicit, deterministic cleanup
    return 0;
}
```

**Trade-off**: You give up "lazy, zero-effort" creation and must call `init()` / `deinit()` manually — but you gain:
- Deterministic destruction at a known point in time
- Controlled teardown order (matters when resources depend on each other)
- No surprise static-destruction-order issues at exit

### Approach 5: Naive Mutex (AVOID - for comparison)

```cpp
// ❌ Issues with this approach:
// 1. Locks on EVERY call (unnecessary synchronization overhead)
// 2. Manual `new` - never deleted (memory leak)
// 3. Can be optimized into a "double-checked locking" bug if misused

#include <iostream>
#include <mutex>
using namespace std;

class Logger {
private:
    Logger() {}
    Logger(const Logger&) = delete;
    Logger& operator=(const Logger&) = delete;

    static Logger* instance;
    static mutex mtx;

public:
    static Logger* getInstance() {
        lock_guard<mutex> lock(mtx);   // locks every single call
        if (instance == nullptr) {
            instance = new Logger();   // never freed
        }
        return instance;
    }

    void log(const string& message) {
        cout << "[LOG] " << message << endl;
    }
};

Logger* Logger::instance = nullptr;
mutex Logger::mtx;
```

### Comparison

| Approach | Thread-safe | Locking cost | Lifetime control | Complexity |
|----------|-------------|--------------|------------------|------------|
| **Meyers (static local)** | ✅ (guaranteed) | Free after init | ❌ Destroyed at exit (uncontrolled) | Simplest |
| **Lambda-factory** | ✅ (guaranteed) | Free after init | ❌ Destroyed at exit (uncontrolled) | Simple |
| **`std::once_flag`** | ✅ | Once | ⚠️ Manual delete | Medium |
| **Explicit init/deinit** | ⚠️ Your job | Free | ✅ Deterministic | Medium |
| **Naive mutex** | ✅ | Every call | ❌ Leaks | Simple but flawed |

**Interview tip**: Mention the **Meyers singleton** first — it's the idiomatic C++11 answer (thread-safe by language guarantee). Use the **lambda-factory** variant when construction needs complex setup — no `call_once` required. If you need **deterministic destruction** (resources with teardown ordering, or statics with interdependencies), switch to explicit **init/deinit**. Reserve `std::call_once` for cases where you can't use function-local statics.

### Python Singleton Approaches

**Python**
```python
# Approach A: Override __new__ (classic Python singleton)
class Logger:
    _instance = None

    def __new__(cls):
        if cls._instance is None:
            cls._instance = super().__new__(cls)
        return cls._instance

    def log(self, message: str) -> None:
        print(f"[LOG] {message}")


logger1 = Logger()
logger2 = Logger()
print(logger1 is logger2)   # True (same instance)
logger1.log("Application started")
```

**Note**: `__new__` runs *before* `__init__` on every call, so `__init__` would re-run on each `Logger()` — keep initialization out of `__init__` or guard it with a flag. Python doesn't have private constructors, so the "exactly one instance" rule is enforced by convention.

```python
# Approach B: Module-level singleton (most Pythonic)
# logger.py
class _Logger:              # underscore = "private, don't touch"
    def log(self, message: str) -> None:
        print(f"[LOG] {message}")

logger = _Logger()          # created once when module is imported
```
```python
# usage.py
from logger import logger   # same object everywhere in the process

logger.log("Application started")
```

**Note**: A module is imported once per process, so a module-level instance *is* a singleton — zero machinery, works with plain classes, trivially testable. This is the idiomatic Python answer.

```python
# Approach C: Explicit init/deinit (controlled lifetime, like C++ approach 4)
class Logger:
    _instance = None

    def __init__(self):
        raise RuntimeError("Use Logger.init() / Logger.get()")

    @classmethod
    def init(cls):
        if cls._instance is not None:
            raise RuntimeError("Logger already initialized")
        cls._instance = object.__new__(cls)
        # ... allocate resources, open files, connect to sinks ...
        return cls._instance

    @classmethod
    def deinit(cls):
        # ... release resources in a deterministic order ...
        cls._instance = None

    @classmethod
    def get(cls):
        if cls._instance is None:
            raise RuntimeError("Logger not initialized - call Logger.init() first")
        return cls._instance

    def log(self, message: str) -> None:
        print(f"[LOG] {message}")


Logger.init()
Logger.get().log("Application started")
Logger.get().log("Working...")
Logger.deinit()     # explicit, deterministic cleanup
```

**Note**: The `__init__` guard plus `object.__new__(cls)` blocks direct construction (`Logger()` raises) and forces the init/get/deinit lifecycle — the Python analogue of C++'s private constructor.

**Python comparison vs C++**: Python's GIL makes many thread-safety concerns moot for simple singletons, but `__new__`-based singletons aren't inherently race-free either — use a lock if you must. **Many consider Singleton an anti-pattern in any language**; in Python, dependency injection or the module-level pattern is almost always better. For a config/db object, `@lru_cache` on a factory function is another clean single-instance trick.

### 2. Factory Method

**Purpose**: Create objects without specifying their exact class.

**Use when**: Multiple types share a base but differ in creation logic.

**C++**
```cpp
#include <iostream>
#include <memory>
using namespace std;

// Product interface
class Transport {
public:
    virtual void deliver() const = 0;
    virtual ~Transport() {}
};

// Concrete products
class Truck : public Transport {
public:
    void deliver() const override { cout << "Delivering by truck (land)" << endl; }
};

class Ship : public Transport {
public:
    void deliver() const override { cout << "Delivering by ship (sea)" << endl; }
};

class Plane : public Transport {
public:
    void deliver() const override { cout << "Delivering by plane (air)" << endl; }
};

// Factory (creator)
class Logistics {
public:
    virtual Transport* createTransport() = 0;  // factory method
    virtual ~Logistics() {}

    // Template method using the factory
    void planDelivery() {
        Transport* t = createTransport();
        t->deliver();
        delete t;
    }
};

class RoadLogistics : public Logistics {
public:
    Transport* createTransport() override { return new Truck(); }
};

class SeaLogistics : public Logistics {
public:
    Transport* createTransport() override { return new Ship(); }
};

class AirLogistics : public Logistics {
public:
    Transport* createTransport() override { return new Plane(); }
};

int main() {
    Logistics* logistics = new RoadLogistics();
    logistics->planDelivery();   // Delivering by truck

    delete logistics;
    logistics = new SeaLogistics();
    logistics->planDelivery();   // Delivering by ship

    delete logistics;
    return 0;
}
```

**Python**
```python
# Product interface
class Transport:
    def deliver(self) -> None:
        raise NotImplementedError


# Concrete products
class Truck(Transport):
    def deliver(self) -> None:
        print("Delivering by truck (land)")


class Ship(Transport):
    def deliver(self) -> None:
        print("Delivering by ship (sea)")


class Plane(Transport):
    def deliver(self) -> None:
        print("Delivering by plane (air)")


# Factory (creator)
class Logistics:
    def create_transport(self) -> Transport:   # factory method
        raise NotImplementedError

    # Template method using the factory
    def plan_delivery(self) -> None:
        transport = self.create_transport()
        transport.deliver()


class RoadLogistics(Logistics):
    def create_transport(self) -> Transport:
        return Truck()


class SeaLogistics(Logistics):
    def create_transport(self) -> Transport:
        return Ship()


class AirLogistics(Logistics):
    def create_transport(self) -> Transport:
        return Plane()


logistics = RoadLogistics()
logistics.plan_delivery()    # Delivering by truck

logistics = SeaLogistics()
logistics.plan_delivery()    # Delivering by ship
```

**Python note**: The class structure maps 1:1. The simpler "simple factory" variant (a plain function with if/elif) is also common in Python:

```python
def create_transport(route_type: str) -> Transport:
    factories = {"road": Truck, "sea": Ship, "air": Plane}
    return factories[route_type]()      # dict lookup instead of if/elif
```

### 3. Builder Pattern

**Purpose**: Construct complex objects step by step, separating construction from representation.

**Use when**: Objects with many optional parameters.

**C++**
```cpp
#include <iostream>
#include <string>
using namespace std;

// Product
class Pizza {
public:
    string size;
    string crust;
    bool cheese;
    bool pepperoni;
    bool mushrooms;
    bool olives;

    void show() const {
        cout << "Pizza: " << size << ", " << crust << " crust"
             << (cheese ? ", cheese" : "")
             << (pepperoni ? ", pepperoni" : "")
             << (mushrooms ? ", mushrooms" : "")
             << (olives ? ", olives" : "") << endl;
    }
};

// Builder
class PizzaBuilder {
private:
    Pizza pizza;

public:
    PizzaBuilder& setSize(const string& s) { pizza.size = s; return *this; }
    PizzaBuilder& setCrust(const string& c) { pizza.crust = c; return *this; }
    PizzaBuilder& addCheese() { pizza.cheese = true; return *this; }
    PizzaBuilder& addPepperoni() { pizza.pepperoni = true; return *this; }
    PizzaBuilder& addMushrooms() { pizza.mushrooms = true; return *this; }
    PizzaBuilder& addOlives() { pizza.olives = true; return *this; }

    Pizza build() { return pizza; }
};

int main() {
    Pizza pizza = PizzaBuilder()
                    .setSize("Large")
                    .setCrust("Thin")
                    .addCheese()
                    .addPepperoni()
                    .addMushrooms()
                    .build();

    pizza.show();  // Pizza: Large, Thin crust, cheese, pepperoni, mushrooms

    Pizza margherita = PizzaBuilder()
                          .setSize("Medium")
                          .setCrust("Classic")
                          .addCheese()
                          .build();
    margherita.show();
    return 0;
}
```

**Python**
```python
# Product
class Pizza:
    def __init__(self):
        self.size = None
        self.crust = None
        self.cheese = False
        self.pepperoni = False
        self.mushrooms = False
        self.olives = False

    def show(self) -> None:
        extras = []
        if self.cheese: extras.append("cheese")
        if self.pepperoni: extras.append("pepperoni")
        if self.mushrooms: extras.append("mushrooms")
        if self.olives: extras.append("olives")
        print(f"Pizza: {self.size}, {self.crust} crust"
              + (", " + ", ".join(extras) if extras else ""))


# Builder - each setter returns self for chaining
class PizzaBuilder:
    def __init__(self):
        self.pizza = Pizza()

    def set_size(self, s: str) -> "PizzaBuilder":
        self.pizza.size = s
        return self

    def set_crust(self, c: str) -> "PizzaBuilder":
        self.pizza.crust = c
        return self

    def add_cheese(self) -> "PizzaBuilder":
        self.pizza.cheese = True
        return self

    def add_pepperoni(self) -> "PizzaBuilder":
        self.pizza.pepperoni = True
        return self

    def add_mushrooms(self) -> "PizzaBuilder":
        self.pizza.mushrooms = True
        return self

    def add_olives(self) -> "PizzaBuilder":
        self.pizza.olives = True
        return self

    def build(self) -> Pizza:
        return self.pizza


pizza = (PizzaBuilder()
         .set_size("Large")
         .set_crust("Thin")
         .add_cheese()
         .add_pepperoni()
         .add_mushrooms()
         .build())
pizza.show()  # Pizza: Large, Thin crust, cheese, pepperoni, mushrooms

margherita = (PizzaBuilder()
              .set_size("Medium")
              .set_crust("Classic")
              .add_cheese()
              .build())
margherita.show()
```

**Python note**: Method chaining works identically (`return self`). But with keyword arguments, Python often doesn't need a Builder at all:

```python
class Pizza:
    def __init__(self, size: str, crust: str,
                 cheese: bool = False, pepperoni: bool = False,
                 mushrooms: bool = False, olives: bool = False):
        ...

# Named kwargs replace the whole builder for many cases:
pizza = Pizza("Large", "Thin", cheese=True, pepperoni=True, mushrooms=True)
```

Use the Builder pattern when construction has **steps/order** or **validation between steps**; use keyword args for simple many-optional-fields objects.

---

### 4. Prototype Pattern

**Purpose**: Create new objects by **cloning an existing object** (the prototype) instead of constructing from scratch.

**Use when**: Object creation is expensive (heavy DB/IO/file init) or you need many pre-configured variations of the same object.

**C++**
```cpp
#include <iostream>
#include <memory>
#include <string>
#include <unordered_map>
using namespace std;

// Prototype interface
class Shape {
public:
    virtual unique_ptr<Shape> clone() const = 0;
    virtual void draw() const = 0;
    virtual ~Shape() {}
};

// Concrete prototype - clone() copies via the copy constructor
class Circle : public Shape {
    double radius;
public:
    explicit Circle(double r) : radius(r) {}
    unique_ptr<Shape> clone() const override {
        return make_unique<Circle>(*this);
    }
    void draw() const override {
        cout << "Circle(r=" << radius << ")" << endl;
    }
};

class Rectangle : public Shape {
    double w, h;
public:
    Rectangle(double w, double h) : w(w), h(h) {}
    unique_ptr<Shape> clone() const override {
        return make_unique<Rectangle>(*this);
    }
    void draw() const override {
        cout << "Rectangle(" << w << "x" << h << ")" << endl;
    }
};

// Prototype registry - pre-configured objects to clone from
class ShapeRegistry {
    unordered_map<string, unique_ptr<Shape>> prototypes;
public:
    void add(const string& key, unique_ptr<Shape> shape) {
        prototypes[key] = move(shape);
    }
    unique_ptr<Shape> create(const string& key) const {
        auto it = prototypes.find(key);
        return it != prototypes.end() ? it->second->clone() : nullptr;
    }
};

int main() {
    ShapeRegistry registry;
    registry.add("big-circle", make_unique<Circle>(10.0));
    registry.add("banner", make_unique<Rectangle>(100.0, 20.0));

    auto c1 = registry.create("big-circle");
    auto c2 = registry.create("big-circle");   // cloned, not re-constructed

    c1->draw();   // Circle(r=10)
    c2->draw();   // Circle(r=10)
    return 0;
}
```

**Python**
```python
import copy


# Prototype interface
class Shape:
    def clone(self) -> "Shape":
        raise NotImplementedError

    def draw(self) -> None:
        raise NotImplementedError


# Concrete prototype - clone() copies all attributes
class Circle(Shape):
    def __init__(self, radius: float) -> None:
        self.radius = radius

    def clone(self) -> "Circle":
        return copy.deepcopy(self)

    def draw(self) -> None:
        print(f"Circle(r={self.radius})")


class Rectangle(Shape):
    def __init__(self, w: float, h: float) -> None:
        self.w, self.h = w, h

    def clone(self) -> "Rectangle":
        return copy.deepcopy(self)

    def draw(self) -> None:
        print(f"Rectangle({self.w}x{self.h})")


# Prototype registry - pre-configured objects to clone from
class ShapeRegistry:
    def __init__(self) -> None:
        self._prototypes: dict[str, Shape] = {}

    def add(self, key: str, shape: Shape) -> None:
        self._prototypes[key] = shape

    def create(self, key: str) -> Shape:
        return self._prototypes[key].clone()


registry = ShapeRegistry()
registry.add("big-circle", Circle(10.0))
registry.add("banner", Rectangle(100.0, 20.0))

c1 = registry.create("big-circle")
c2 = registry.create("big-circle")   # cloned, not re-constructed

c1.draw()   # Circle(r=10.0)
c2.draw()   # Circle(r=10.0)
```

**Python note**: The `copy` module **is** Python's prototype mechanism — `copy.copy()` (shallow) and `copy.deepcopy()` (deep). Implement the `__copy__`/`__deepcopy__` dunders when a class needs custom cloning (e.g., don't copy a cached DB handle).

---

## Structural Patterns

### 5. Adapter Pattern

**Purpose**: Convert one interface to another so incompatible classes can work together.

**Use when**: Integrating legacy code with new systems.

**C++**
```cpp
#include <iostream>
using namespace std;

// Target interface (what client expects)
class USCharger {
public:
    virtual void chargeUS(int voltage) = 0;
    virtual ~USCharger() {}
};

// Client works with USCharger
class Laptop {
public:
    void plugIn(USCharger* charger) {
        charger->chargeUS(120);
    }
};

// Existing incompatible class (legacy)
class EuroCharger {
public:
    void chargeEuro(int voltage) {
        cout << "Charging with Euro plug, " << voltage << "V" << endl;
    }
};

// Adapter - makes EuroCharger work with USCharger
class EuroToUSAdapter : public USCharger {
private:
    EuroCharger* euroCharger;
public:
    EuroToUSAdapter(EuroCharger* e) : euroCharger(e) {}

    void chargeUS(int voltage) override {
        // Convert 120V US to 230V Euro
        int converted = voltage * 230 / 120;
        euroCharger->chargeEuro(converted);
    }
};

int main() {
    Laptop laptop;

    // Laptop expects USCharger, but we have EuroCharger
    EuroCharger euro;
    EuroToUSAdapter adapter(&euro);

    laptop.plugIn(&adapter);  // works!
    // Charging with Euro plug, 230V
    return 0;
}
```

**Python**
```python
# Target interface (what client expects)
class USCharger:
    def charge_us(self, voltage: int) -> None:
        raise NotImplementedError


# Client works with USCharger
class Laptop:
    def plug_in(self, charger: USCharger) -> None:
        charger.charge_us(120)


# Existing incompatible class (legacy)
class EuroCharger:
    def charge_euro(self, voltage: int) -> None:
        print(f"Charging with Euro plug, {voltage}V")


# Adapter - makes EuroCharger work with USCharger
class EuroToUSAdapter(USCharger):
    def __init__(self, euro_charger: EuroCharger):
        self._euro = euro_charger

    def charge_us(self, voltage: int) -> None:
        # Convert 120V US to 230V Euro
        converted = voltage * 230 // 120
        self._euro.charge_euro(converted)


laptop = Laptop()

# Laptop expects USCharger, but we have EuroCharger
euro = EuroCharger()
adapter = EuroToUSAdapter(euro)

laptop.plug_in(adapter)   # works!
# Charging with Euro plug, 230V
```

**Python note**: Because of duck typing, the adapter doesn't even need to inherit `USCharger` — it just needs a `charge_us()` method. Inheritance documents intent; duck typing makes the pattern more flexible. Object adapter (wrapping via `__init__`) is the common form; class adapter (multiple inheritance) exists but is rare.

### 6. Decorator Pattern

**Purpose**: Add behavior to objects dynamically, without modifying them.

**Use when**: Adding optional features (toppings, add-ons).

**C++**
```cpp
#include <iostream>
#include <memory>
#include <string>
using namespace std;

// Component interface
class Beverage {
public:
    virtual string getDescription() const = 0;
    virtual double cost() const = 0;
    virtual ~Beverage() {}
};

// Concrete component
class Espresso : public Beverage {
public:
    string getDescription() const override { return "Espresso"; }
    double cost() const override { return 2.50; }
};

// Decorator base
class CondimentDecorator : public Beverage {
protected:
    unique_ptr<Beverage> beverage;
public:
    CondimentDecorator(unique_ptr<Beverage> b) : beverage(move(b)) {}
};

// Concrete decorators
class Milk : public CondimentDecorator {
public:
    Milk(unique_ptr<Beverage> b) : CondimentDecorator(move(b)) {}
    string getDescription() const override {
        return beverage->getDescription() + ", Milk";
    }
    double cost() const override { return beverage->cost() + 0.50; }
};

class Sugar : public CondimentDecorator {
public:
    Sugar(unique_ptr<Beverage> b) : CondimentDecorator(move(b)) {}
    string getDescription() const override {
        return beverage->getDescription() + ", Sugar";
    }
    double cost() const override { return beverage->cost() + 0.25; }
};

class WhippedCream : public CondimentDecorator {
public:
    WhippedCream(unique_ptr<Beverage> b) : CondimentDecorator(move(b)) {}
    string getDescription() const override {
        return beverage->getDescription() + ", Whipped Cream";
    }
    double cost() const override { return beverage->cost() + 0.75; }
};

int main() {
    // Espresso with milk and sugar
    auto coffee = make_unique<WhippedCream>(
                      make_unique<Sugar>(
                          make_unique<Milk>(
                              make_unique<Espresso>())));

    cout << coffee->getDescription() << ": $" << coffee->cost() << endl;
    // Espresso, Milk, Sugar, Whipped Cream: $4.00
    return 0;
}
```

**Python**
```python
# Component interface
class Beverage:
    def get_description(self) -> str:
        raise NotImplementedError

    def cost(self) -> float:
        raise NotImplementedError


# Concrete component
class Espresso(Beverage):
    def get_description(self) -> str:
        return "Espresso"

    def cost(self) -> float:
        return 2.50


# Decorator base - wraps a beverage
class CondimentDecorator(Beverage):
    def __init__(self, beverage: Beverage):
        self._beverage = beverage

    def get_description(self) -> str:
        return self._beverage.get_description()

    def cost(self) -> float:
        return self._beverage.cost()


# Concrete decorators
class Milk(CondimentDecorator):
    def get_description(self) -> str:
        return self._beverage.get_description() + ", Milk"

    def cost(self) -> float:
        return self._beverage.cost() + 0.50


class Sugar(CondimentDecorator):
    def get_description(self) -> str:
        return self._beverage.get_description() + ", Sugar"

    def cost(self) -> float:
        return self._beverage.cost() + 0.25


class WhippedCream(CondimentDecorator):
    def get_description(self) -> str:
        return self._beverage.get_description() + ", Whipped Cream"

    def cost(self) -> float:
        return self._beverage.cost() + 0.75


# Espresso with milk, sugar and whipped cream
coffee = WhippedCream(Sugar(Milk(Espresso())))

print(f"{coffee.get_description()}: ${coffee.cost()}")
# Espresso, Milk, Sugar, Whipped Cream: $4.0
```

**Python note**: The pattern maps 1:1 (composition + delegation). Python's `@decorator` *syntax* is a different, related idea — it wraps functions/methods, not objects, but same spirit: add behavior without modifying the original. `functools.wraps` preserves metadata when writing function decorators.

```python
def add_logging(func):
    import functools
    @functools.wraps(func)
    def wrapper(*args, **kwargs):
        print(f"Calling {func.__name__}")
        return func(*args, **kwargs)
    return wrapper

@add_logging
def greet(name): return f"Hello {name}"
```

### 7. Facade Pattern

**Purpose**: Provide a simplified interface to a complex subsystem.

**Use when**: Hiding complexity from the client.

```cpp
#include <iostream>
using namespace std;

// Complex subsystem - many classes
class CPU {
public:
    void start() { cout << "CPU starting" << endl; }
    void execute() { cout << "CPU executing" << endl; }
    void shutdown() { cout << "CPU shutting down" << endl; }
};

class Memory {
public:
    void load() { cout << "Memory loading data" << endl; }
    void clear() { cout << "Memory cleared" << endl; }
};

class HardDrive {
public:
    void read() { cout << "Hard drive reading" << endl; }
    void stop() { cout << "Hard drive stopped" << endl; }
};

class GraphicsCard {
public:
    void init() { cout << "Graphics initialized" << endl; }
    void stop() { cout << "Graphics stopped" << endl; }
};

// Facade - simple interface
class Computer {
private:
    CPU cpu;
    Memory mem;
    HardDrive hd;
    GraphicsCard gpu;

public:
    void powerOn() {
        cpu.start();
        mem.load();
        hd.read();
        gpu.init();
        cpu.execute();
        cout << "Computer ready!" << endl;
    }

    void powerOff() {
        gpu.stop();
        hd.stop();
        mem.clear();
        cpu.shutdown();
        cout << "Computer off" << endl;
    }
};

int main() {
    Computer computer;
    computer.powerOn();   // ONE call instead of 4+
    // CPU starting
    // Memory loading data
    // Hard drive reading
    // Graphics initialized
    // CPU executing
    // Computer ready!

    computer.powerOff();
    return 0;
}
```

**Python**
```python
# Complex subsystem - many classes
class CPU:
    def start(self): print("CPU starting")
    def execute(self): print("CPU executing")
    def shutdown(self): print("CPU shutting down")


class Memory:
    def load(self): print("Memory loading data")
    def clear(self): print("Memory cleared")


class HardDrive:
    def read(self): print("Hard drive reading")
    def stop(self): print("Hard drive stopped")


class GraphicsCard:
    def init(self): print("Graphics initialized")
    def stop(self): print("Graphics stopped")


# Facade - simple interface
class Computer:
    def __init__(self):
        self.cpu = CPU()
        self.mem = Memory()
        self.hd = HardDrive()
        self.gpu = GraphicsCard()

    def power_on(self) -> None:
        self.cpu.start()
        self.mem.load()
        self.hd.read()
        self.gpu.init()
        self.cpu.execute()
        print("Computer ready!")

    def power_off(self) -> None:
        self.gpu.stop()
        self.hd.stop()
        self.mem.clear()
        self.cpu.shutdown()
        print("Computer off")


computer = Computer()
computer.power_on()   # ONE call instead of 4+
# CPU starting
# Memory loading data
# Hard drive reading
# Graphics initialized
# CPU executing
# Computer ready!

computer.power_off()
```

**Python note**: Direct translation — facade composes the subsystem objects in `__init__` and exposes two methods. Python has no access-control enforcement, so "facade" is purely a naming/discipline convention: clients are expected to call `Computer` instead of reaching into `cpu`/`mem` directly.

---

### 8. Composite Pattern

**Purpose**: Compose objects into **tree structures** and treat individual objects and compositions uniformly through one interface.

**Use when**: Hierarchical data — file systems, org charts, UI component trees, menus, nested categories.

**C++**
```cpp
#include <iostream>
#include <memory>
#include <string>
#include <vector>
using namespace std;

// Component - ONE interface for both leaf and composite
class FileSystemItem {
public:
    virtual int size() const = 0;
    virtual void print(const string& indent = "") const = 0;
    virtual ~FileSystemItem() {}
};

// Leaf - no children
class File : public FileSystemItem {
    string name;
    int bytes;
public:
    File(const string& name, int bytes) : name(name), bytes(bytes) {}
    int size() const override { return bytes; }
    void print(const string& indent) const override {
        cout << indent << "- " << name << " (" << bytes << " KB)" << endl;
    }
};

// Composite - holds children, delegates the work to them
class Folder : public FileSystemItem {
    string name;
    vector<unique_ptr<FileSystemItem>> children;
public:
    explicit Folder(const string& name) : name(name) {}
    void add(unique_ptr<FileSystemItem> item) {
        children.push_back(std::move(item));
    }
    // Size = sum over children (recursion through the tree)
    int size() const override {
        int total = 0;
        for (const auto& child : children) total += child->size();
        return total;
    }
    // Default args are NOT inherited - repeat "= \"\"" here
    void print(const string& indent = "") const override {
        cout << indent << "+ " << name << "/" << endl;
        for (const auto& child : children) child->print(indent + "  ");
    }
};

int main() {
    Folder root("project");
    root.add(make_unique<File>("README.md", 4));

    auto src = make_unique<Folder>("src");
    src->add(make_unique<File>("main.cpp", 12));
    src->add(make_unique<File>("utils.cpp", 8));
    root.add(std::move(src));

    root.print();                                        // whole tree
    cout << "Total: " << root.size() << " KB" << endl;   // Total: 24 KB
    return 0;
}
```

**Python**
```python
# Component - ONE interface for both leaf and composite
class FileSystemItem:
    def size(self) -> int:
        raise NotImplementedError

    def print(self, indent: str = "") -> None:
        raise NotImplementedError


# Leaf - no children
class File(FileSystemItem):
    def __init__(self, name: str, size_bytes: int) -> None:
        self.name = name
        self.size_bytes = size_bytes

    def size(self) -> int:
        return self.size_bytes

    def print(self, indent: str = "") -> None:
        print(f"{indent}- {self.name} ({self.size_bytes} KB)")


# Composite - holds children, delegates the work to them
class Folder(FileSystemItem):
    def __init__(self, name: str) -> None:
        self.name = name
        self.children: list[FileSystemItem] = []

    def add(self, item: FileSystemItem) -> None:
        self.children.append(item)

    def size(self) -> int:
        # Size = sum over children (recursion through the tree)
        return sum(child.size() for child in self.children)

    def print(self, indent: str = "") -> None:
        print(f"{indent}+ {self.name}/")
        for child in self.children:
            child.print(indent + "  ")


root = Folder("project")
root.add(File("README.md", 4))

src = Folder("src")
src.add(File("main.cpp", 12))
src.add(File("utils.cpp", 8))
root.add(src)

root.print()                          # whole tree
print(f"Total: {root.size()} KB")     # Total: 24 KB
```

**Python note**: You use composites daily — GUI/DOM trees, Django template inheritance trees, `xml.etree` element trees, PyTorch `nn.Module` containers that forward calls to child modules. The tell-tale sign: `size()`/`print()` work the same on a leaf and on a whole subtree.

---

### 9. Proxy Pattern

**Purpose**: Provide a **placeholder** for another object to control access to it — the proxy and the real object share the same interface.

**Use when**: Lazy loading (virtual proxy), access control (protection proxy), caching (smart proxy), remote calls (remote proxy).

**C++**
```cpp
#include <iostream>
#include <memory>
#include <string>
using namespace std;

// Subject interface - real object and proxy look identical
class Image {
public:
    virtual void display() = 0;
    virtual ~Image() {}
};

// Real subject - expensive to create (reads the full file from disk)
class RealImage : public Image {
    string filename;
public:
    explicit RealImage(const string& filename) : filename(filename) {
        cout << "[Disk] Loading " << filename << " (12 MB)..." << endl;
    }
    void display() override {
        cout << "[Render] " << filename << endl;
    }
};

// Proxy - same interface; defers the expensive creation until first use
class LazyImageProxy : public Image {
    string filename;
    unique_ptr<RealImage> real;   // stays null until needed
public:
    explicit LazyImageProxy(const string& filename) : filename(filename) {}
    void display() override {
        if (!real) real = make_unique<RealImage>(filename);  // lazy load
        real->display();
    }
};

int main() {
    LazyImageProxy img("photo.png");
    cout << "Proxy created - nothing loaded yet" << endl;

    img.display();   // loads NOW, then renders
    img.display();   // already loaded - no second disk read
    return 0;
}
```

Output:
```
Proxy created - nothing loaded yet
[Disk] Loading photo.png (12 MB)...
[Render] photo.png
[Render] photo.png
```

**Python**
```python
# Subject interface - real object and proxy look identical
class Image:
    def display(self) -> None:
        raise NotImplementedError


# Real subject - expensive to create (reads the full file from disk)
class RealImage(Image):
    def __init__(self, filename: str) -> None:
        self.filename = filename
        print(f"[Disk] Loading {filename} (12 MB)...")

    def display(self) -> None:
        print(f"[Render] {self.filename}")


# Proxy - same interface; defers the expensive creation until first use
class LazyImageProxy(Image):
    def __init__(self, filename: str) -> None:
        self.filename = filename
        self._real: RealImage | None = None

    def display(self) -> None:
        if self._real is None:
            self._real = RealImage(self.filename)  # lazy load
        self._real.display()


img = LazyImageProxy("photo.png")
print("Proxy created - nothing loaded yet")

img.display()   # loads NOW, then renders
img.display()   # already loaded - no second disk read
```

**Python note**: Idiomatic lazy loading is often just `functools.cached_property` or a `@property` that fills a `_cache` attribute. `__getattr__` can proxy *any* attribute transparently — that's how RPC stubs and mock libraries work. Other proxy flavors: protection (check permissions before delegating), caching (serve repeated results without hitting the real object).

---

## Behavioral Patterns

### 10. Observer Pattern

**Purpose**: Notify multiple objects when another object changes state.

**Use when**: Event systems, pub/sub, UI updates, stock price alerts.

**C++**
```cpp
#include <iostream>
#include <vector>
#include <algorithm>
using namespace std;

// Observer interface
class Observer {
public:
    virtual void update(double price) = 0;
    virtual ~Observer() {}
};

// Subject (observable)
class StockMarket {
private:
    vector<Observer*> observers;
    double price = 0;

public:
    void attach(Observer* o) { observers.push_back(o); }
    void detach(Observer* o) {
        observers.erase(remove(observers.begin(), observers.end(), o), observers.end());
    }

    void setPrice(double newPrice) {
        price = newPrice;
        notifyAll();
    }

    void notifyAll() {
        for (Observer* o : observers) {
            o->update(price);
        }
    }
};

// Concrete observers
class Investor : public Observer {
private:
    string name;
public:
    Investor(string n) : name(n) {}
    void update(double price) override {
        cout << name << " notified: stock price is $" << price << endl;
    }
};

class TradingBot : public Observer {
public:
    void update(double price) override {
        cout << "Bot: ";
        if (price < 50) cout << "BUY signal at $" << price << endl;
        else cout << "HOLD at $" << price << endl;
    }
};

int main() {
    StockMarket market;
    Investor alice("Alice"), bob("Bob");
    TradingBot bot;

    market.attach(&alice);
    market.attach(&bob);
    market.attach(&bot);

    market.setPrice(45.0);
    // Alice notified: stock price is $45
    // Bob notified: stock price is $45
    // Bot: BUY signal at $45

    market.detach(&bob);  // Bob unsubscribes

    market.setPrice(60.0);
    // Alice notified: stock price is $60
    // Bot: HOLD at $60
    return 0;
}
```

**Python**
```python
# Observer interface
class Observer:
    def update(self, price: float) -> None:
        raise NotImplementedError


# Subject (observable)
class StockMarket:
    def __init__(self):
        self._observers = []
        self._price = 0.0

    def attach(self, observer: Observer) -> None:
        self._observers.append(observer)

    def detach(self, observer: Observer) -> None:
        self._observers.remove(observer)

    def set_price(self, new_price: float) -> None:
        self._price = new_price
        self._notify_all()

    def _notify_all(self) -> None:
        for observer in self._observers:
            observer.update(self._price)


# Concrete observers
class Investor(Observer):
    def __init__(self, name: str):
        self.name = name

    def update(self, price: float) -> None:
        print(f"{self.name} notified: stock price is ${price}")


class TradingBot(Observer):
    def update(self, price: float) -> None:
        if price < 50:
            print(f"Bot: BUY signal at ${price}")
        else:
            print(f"Bot: HOLD at ${price}")


market = StockMarket()
alice = Investor("Alice")
bob = Investor("Bob")
bot = TradingBot()

market.attach(alice)
market.attach(bob)
market.attach(bot)

market.set_price(45.0)
# Alice notified: stock price is $45
# Bob notified: stock price is $45
# Bot: BUY signal at $45

market.detach(bob)  # Bob unsubscribes

market.set_price(60.0)
# Alice notified: stock price is $60
# Bot: HOLD at $60
```

**Python note**: No pointers, so attach/detach pass object references directly. Duck typing means observers don't need to subclass `Observer` — any object with `update(price)` works. For one-off callbacks, Python often uses plain functions or `functools.partial` instead of full observer classes. The standard library's `asyncio` and event-driven frameworks (e.g., `weakref.WeakSet` for observers) are real-world Observer uses.

### 11. Strategy Pattern

**Purpose**: Define a family of algorithms and make them interchangeable at runtime.

**Use when**: Multiple algorithms for the same task (sorting, pricing, compression).

```cpp
#include <iostream>
#include <memory>
using namespace std;

// Strategy interface
class SortingStrategy {
public:
    virtual void sort(int data[], int n) = 0;
    virtual ~SortingStrategy() {}
};

// Concrete strategies
class BubbleSort : public SortingStrategy {
public:
    void sort(int data[], int n) override {
        cout << "Using Bubble Sort" << endl;
        // bubble sort implementation
    }
};

class QuickSort : public SortingStrategy {
public:
    void sort(int data[], int n) override {
        cout << "Using Quick Sort" << endl;
        // quick sort implementation
    }
};

class MergeSort : public SortingStrategy {
public:
    void sort(int data[], int n) override {
        cout << "Using Merge Sort" << endl;
        // merge sort implementation
    }
};

// Context - uses the strategy
class Sorter {
private:
    unique_ptr<SortingStrategy> strategy;

public:
    void setStrategy(unique_ptr<SortingStrategy> s) {
        strategy = move(s);
    }

    void performSort(int data[], int n) {
        if (!strategy) {
            cout << "No strategy set" << endl;
            return;
        }
        strategy->sort(data, n);
    }
};

int main() {
    int data[] = {5, 2, 8, 1, 9};
    int n = 5;

    Sorter sorter;
    sorter.setStrategy(make_unique<BubbleSort>());
    sorter.performSort(data, n);   // Using Bubble Sort

    sorter.setStrategy(make_unique<QuickSort>());
    sorter.performSort(data, n);   // Using Quick Sort

    sorter.setStrategy(make_unique<MergeSort>());
    sorter.performSort(data, n);   // Using Merge Sort
    return 0;
}
```

**Python**
```python
# Strategy interface
class SortingStrategy:
    def sort(self, data: list[int]) -> None:
        raise NotImplementedError


# Concrete strategies
class BubbleSort(SortingStrategy):
    def sort(self, data: list[int]) -> None:
        print("Using Bubble Sort")
        # bubble sort implementation


class QuickSort(SortingStrategy):
    def sort(self, data: list[int]) -> None:
        print("Using Quick Sort")
        # quick sort implementation


class MergeSort(SortingStrategy):
    def sort(self, data: list[int]) -> None:
        print("Using Merge Sort")
        # merge sort implementation


# Context - uses the strategy
class Sorter:
    def __init__(self):
        self._strategy = None

    def set_strategy(self, strategy: SortingStrategy) -> None:
        self._strategy = strategy

    def perform_sort(self, data: list[int]) -> None:
        if self._strategy is None:
            print("No strategy set")
            return
        self._strategy.sort(data)


data = [5, 2, 8, 1, 9]

sorter = Sorter()
sorter.set_strategy(BubbleSort())
sorter.perform_sort(data)   # Using Bubble Sort

sorter.set_strategy(QuickSort())
sorter.perform_sort(data)   # Using Quick Sort

sorter.set_strategy(MergeSort())
sorter.perform_sort(data)   # Using Merge Sort
```

**Python note**: The pattern translates directly. But because functions are first-class, the strategy can be a **plain function or lambda** — no classes needed:

```python
def bubble_sort(data): print("Using Bubble Sort")
def quick_sort(data): print("Using Quick Sort")

class Sorter:
    def __init__(self):
        self._strategy = None
    def set_strategy(self, strategy):
        self._strategy = strategy
    def perform_sort(self, data):
        if self._strategy is None:
            print("No strategy set"); return
        self._strategy(data)

sorter.set_strategy(bubble_sort)   # pass a function, not an object
```

This is the Pythonic strategy: `sort(key=..., reverse=...)` and `sorted(..., key=len)` are real-world Strategy uses — `key` is an injectable function.

### 12. Iterator Pattern

**Definition**: Provide sequential access to elements of a collection without exposing its internal structure. **In C++, STL iterators implement this pattern**.

**C++**
```cpp
#include <iostream>
#include <vector>
#include <map>
using namespace std;

int main() {
    // STL already provides iterators for all containers
    vector<int> nums = {1, 2, 3, 4, 5};

    // Forward iteration
    for (auto it = nums.begin(); it != nums.end(); ++it) {
        cout << *it << " ";    // 1 2 3 4 5
    }

    // Reverse iteration
    for (auto it = nums.rbegin(); it != nums.rend(); ++it) {
        cout << *it << " ";    // 5 4 3 2 1
    }

    // Map iteration (pairs)
    map<string, int> scores = {{"alice", 90}, {"bob", 85}};
    for (auto it = scores.begin(); it != scores.end(); ++it) {
        cout << it->first << ": " << it->second << endl;
    }

    // Iterator arithmetic (like pointers)
    auto mid = nums.begin() + nums.size() / 2;
    cout << *mid << endl;      // 3
    return 0;
}
```

**Python**
```python
# Iteration is built into Python - for loops use the iterator protocol
nums = [1, 2, 3, 4, 5]

# Forward iteration
for n in nums:
    print(n, end=" ")        # 1 2 3 4 5
print()

# Reverse iteration
for n in reversed(nums):
    print(n, end=" ")        # 5 4 3 2 1
print()

# Dict iteration (keys, values, items)
scores = {"alice": 90, "bob": 85}
for name, score in scores.items():
    print(f"{name}: {score}")

# Python has no iterator arithmetic; use slicing instead
mid = nums[len(nums) // 2]
print(mid)                   # 3

# Manual iterator protocol (what for loops use under the hood)
it = iter(nums)
print(next(it))              # 1
print(next(it))              # 2

# Custom iterable - implement __iter__ and __next__
class Countdown:
    def __init__(self, start: int):
        self.current = start

    def __iter__(self):                    # returns itself as iterator
        return self

    def __next__(self):                    # produces next value
        if self.current < 1:
            raise StopIteration            # signals the end
        value = self.current
        self.current -= 1
        return value


for n in Countdown(3):
    print(n)                # 3 2 1
```

**Python note**: The iterator protocol is `__iter__` (return an iterator) + `__next__` (return next or raise `StopIteration`). The same `for` loop works on lists, dicts, sets, generators, files — anything iterable. Generators (`yield`) build iterators with zero boilerplate:

```python
def countdown(start: int):
    while start >= 1:
        yield start          # makes this a generator = iterator
        start -= 1

for n in countdown(3):
    print(n)                 # 3 2 1
```

### 13. Command Pattern

**Purpose**: Encapsulate a request as an object, allowing undo/redo, queuing, and logging.

**Use when**: Undo systems, task queues, GUI button actions.

**C++**
```cpp
#include <iostream>
#include <vector>
#include <memory>
using namespace std;

// Receiver - knows how to perform work
class Light {
public:
    void on() { cout << "Light ON" << endl; }
    void off() { cout << "Light OFF" << endl; }
};

// Command interface
class Command {
public:
    virtual void execute() = 0;
    virtual void undo() = 0;
    virtual ~Command() {}
};

// Concrete commands
class LightOnCommand : public Command {
    Light* light;
public:
    LightOnCommand(Light* l) : light(l) {}
    void execute() override { light->on(); }
    void undo() override { light->off(); }
};

class LightOffCommand : public Command {
    Light* light;
public:
    LightOffCommand(Light* l) : light(l) {}
    void execute() override { light->off(); }
    void undo() override { light->on(); }
};

// Invoker - stores and executes commands
class RemoteControl {
private:
    vector<unique_ptr<Command>> history;

public:
    void press(unique_ptr<Command> cmd) {
        cmd->execute();
        history.push_back(move(cmd));
    }

    void undo() {
        if (!history.empty()) {
            history.back()->undo();
            history.pop_back();
        }
    }
};

int main() {
    Light livingRoom;
    RemoteControl remote;

    remote.press(make_unique<LightOnCommand>(&livingRoom));
    // Light ON

    remote.press(make_unique<LightOffCommand>(&livingRoom));
    // Light OFF

    remote.undo();  // Light ON (undo the OFF)

    remote.undo();  // Light OFF (undo the ON)
    return 0;
}
```

**Python**
```python
# Receiver - knows how to perform work
class Light:
    def on(self) -> None:
        print("Light ON")

    def off(self) -> None:
        print("Light OFF")


# Command interface
class Command:
    def execute(self) -> None:
        raise NotImplementedError

    def undo(self) -> None:
        raise NotImplementedError


# Concrete commands
class LightOnCommand(Command):
    def __init__(self, light: Light):
        self.light = light

    def execute(self) -> None:
        self.light.on()

    def undo(self) -> None:
        self.light.off()


class LightOffCommand(Command):
    def __init__(self, light: Light):
        self.light = light

    def execute(self) -> None:
        self.light.off()

    def undo(self) -> None:
        self.light.on()


# Invoker - stores and executes commands
class RemoteControl:
    def __init__(self):
        self._history = []

    def press(self, cmd: Command) -> None:
        cmd.execute()
        self._history.append(cmd)

    def undo(self) -> None:
        if self._history:
            self._history.pop().undo()


living_room = Light()
remote = RemoteControl()

remote.press(LightOnCommand(living_room))
# Light ON

remote.press(LightOffCommand(living_room))
# Light OFF

remote.undo()  # Light ON (undo the OFF)

remote.undo()  # Light OFF (undo the ON)
```

**Python note**: The pattern maps directly (objects hold a receiver reference instead of a pointer). Since functions are first-class, **a function or closure can be a command** for simple cases:

```python
class RemoteControl:
    def __init__(self):
        self._history = []

    def press(self, action, undo_action) -> None:
        action()
        self._history.append(undo_action)

    def undo(self) -> None:
        if self._history:
            self._history.pop()()      # call the stored undo function


remote.press(living_room.on, living_room.off)  # function references
remote.undo()                                   # calls living_room.off
```

For heavier queuing/logging needs, `functools.partial` bundles args with the callable. Real-world Command uses: `tkinter`/GUI button actions, undo stacks in editors, task queues (`queue.Queue` of callables).

---

### 14. Template Method Pattern

**Purpose**: Define the **skeleton of an algorithm** in a base-class method and let subclasses override individual **steps** — without changing the algorithm's structure.

**Use when**: A pipeline with a fixed sequence but variable steps — report generation, data export, framework lifecycle hooks, game turn logic.

**C++**
```cpp
#include <iostream>
#include <string>
using namespace std;

// Abstract class defines the FIXED pipeline
class ReportGenerator {
public:
    // Template method - controls the algorithm's shape
    void generate() {
        string data = fetchData();
        string formatted = format(data);
        deliver(formatted);
    }
    virtual ~ReportGenerator() {}

protected:
    virtual string fetchData() = 0;                 // step: subclass fills in
    virtual string format(const string& data) = 0;  // step: subclass fills in
    virtual void deliver(const string& report) = 0; // step: subclass fills in
};

class PdfReport : public ReportGenerator {
protected:
    string fetchData() override { return "sales numbers"; }
    string format(const string& data) override { return "[PDF] " + data; }
    void deliver(const string& report) override { cout << report << endl; }
};

class CsvReport : public ReportGenerator {
protected:
    string fetchData() override { return "sales,numbers"; }
    string format(const string& data) override { return "CSV(" + data + ")"; }
    void deliver(const string& report) override { cout << report << " -> email" << endl; }
};

int main() {
    PdfReport pdf;
    CsvReport csv;
    pdf.generate();   // [PDF] sales numbers
    csv.generate();   // CSV(sales,numbers) -> email
    return 0;
}
```

**Python**
```python
from abc import ABC, abstractmethod


# Abstract class defines the FIXED pipeline
class ReportGenerator(ABC):
    # Template method - controls the algorithm's shape
    def generate(self) -> None:
        data = self.fetch_data()
        formatted = self.format(data)
        self.deliver(formatted)

    @abstractmethod
    def fetch_data(self) -> str: ...

    @abstractmethod
    def format(self, data: str) -> str: ...

    @abstractmethod
    def deliver(self, report: str) -> None: ...


class PdfReport(ReportGenerator):
    def fetch_data(self) -> str:
        return "sales numbers"

    def format(self, data: str) -> str:
        return f"[PDF] {data}"

    def deliver(self, report: str) -> None:
        print(report)


class CsvReport(ReportGenerator):
    def fetch_data(self) -> str:
        return "sales,numbers"

    def format(self, data: str) -> str:
        return f"CSV({data})"

    def deliver(self, report: str) -> None:
        print(f"{report} -> email")


PdfReport().generate()   # [PDF] sales numbers
CsvReport().generate()   # CSV(sales,numbers) -> email
```

**Python note**: Python has no `final`, so nothing stops a subclass from overriding `generate` itself — protect it by convention (`_generate`) or by making it non-overridable in docs. Optional steps become **hooks**: a base method with a default no-op body (`def on_complete(self) -> None: pass`) that subclasses override when needed. This pattern is the "Hollywood principle": *don't call us, we'll call you* — the framework calls your overrides. `unittest`'s `setUp`/`tearDown` and Django class-based views are real examples.

---

### 15. State Pattern

**Purpose**: Let an object change its **behavior when its internal state changes** — each state becomes its own class, and the object appears to change class.

**Use when**: An object behaves differently depending on its state — media players, order lifecycles, vending machines, connection handling — and you're tired of giant `if (state == ...)` blocks.

**C++**
```cpp
#include <iostream>
#include <memory>
using namespace std;

class MusicPlayer;   // forward declaration

// State interface - one class per state
class PlayerState {
public:
    virtual void play(MusicPlayer& player) = 0;
    virtual void pause(MusicPlayer& player) = 0;
    virtual void stop(MusicPlayer& player) = 0;
    virtual ~PlayerState() {}
};

// Context - delegates ALL behavior to its current state object
class MusicPlayer {
    unique_ptr<PlayerState> state;
public:
    explicit MusicPlayer(unique_ptr<PlayerState> initial) : state(move(initial)) {}
    void setState(unique_ptr<PlayerState> s) { state = move(s); }

    void play()  { state->play(*this); }
    void pause() { state->pause(*this); }
    void stop()  { state->stop(*this); }
};

// Concrete states - declared here, defined below (they create each other)
class PlayingState : public PlayerState {
public:
    void play(MusicPlayer& player) override;
    void pause(MusicPlayer& player) override;
    void stop(MusicPlayer& player) override;
};

class PausedState : public PlayerState {
public:
    void play(MusicPlayer& player) override;
    void pause(MusicPlayer& player) override;
    void stop(MusicPlayer& player) override;
};

class StoppedState : public PlayerState {
public:
    void play(MusicPlayer& player) override;
    void pause(MusicPlayer& player) override;
    void stop(MusicPlayer& player) override;
};

// Definitions - each handler transitions the player to the next state
void PlayingState::play(MusicPlayer& p)  { cout << "Already playing" << endl; }
void PlayingState::pause(MusicPlayer& p) { cout << "Pausing" << endl; p.setState(make_unique<PausedState>()); }
void PlayingState::stop(MusicPlayer& p)  { cout << "Stopping" << endl; p.setState(make_unique<StoppedState>()); }

void PausedState::play(MusicPlayer& p)   { cout << "Resuming" << endl; p.setState(make_unique<PlayingState>()); }
void PausedState::pause(MusicPlayer& p)  { cout << "Already paused" << endl; }
void PausedState::stop(MusicPlayer& p)   { cout << "Stopping" << endl; p.setState(make_unique<StoppedState>()); }

void StoppedState::play(MusicPlayer& p)  { cout << "Playing" << endl; p.setState(make_unique<PlayingState>()); }
void StoppedState::pause(MusicPlayer& p) { cout << "Nothing to pause" << endl; }
void StoppedState::stop(MusicPlayer& p)  { cout << "Already stopped" << endl; }

int main() {
    MusicPlayer player(make_unique<StoppedState>());

    player.play();    // Playing
    player.play();    // Already playing
    player.pause();   // Pausing
    player.stop();    // Stopping
    player.stop();    // Already stopped
    return 0;
}
```

**Python**
```python
# State interface - one class per state
class PlayerState:
    def play(self, player: "MusicPlayer") -> None:
        raise NotImplementedError

    def pause(self, player: "MusicPlayer") -> None:
        raise NotImplementedError

    def stop(self, player: "MusicPlayer") -> None:
        raise NotImplementedError


# Context - delegates ALL behavior to its current state object
class MusicPlayer:
    def __init__(self, initial: PlayerState) -> None:
        self._state = initial

    def set_state(self, state: PlayerState) -> None:
        self._state = state

    def play(self) -> None:
        self._state.play(self)

    def pause(self) -> None:
        self._state.pause(self)

    def stop(self) -> None:
        self._state.stop(self)


class PlayingState(PlayerState):
    def play(self, player: MusicPlayer) -> None:
        print("Already playing")

    def pause(self, player: MusicPlayer) -> None:
        print("Pausing")
        player.set_state(PausedState())

    def stop(self, player: MusicPlayer) -> None:
        print("Stopping")
        player.set_state(StoppedState())


class PausedState(PlayerState):
    def play(self, player: MusicPlayer) -> None:
        print("Resuming")
        player.set_state(PlayingState())

    def pause(self, player: MusicPlayer) -> None:
        print("Already paused")

    def stop(self, player: MusicPlayer) -> None:
        print("Stopping")
        player.set_state(StoppedState())


class StoppedState(PlayerState):
    def play(self, player: MusicPlayer) -> None:
        print("Playing")
        player.set_state(PlayingState())

    def pause(self, player: MusicPlayer) -> None:
        print("Nothing to pause")

    def stop(self, player: MusicPlayer) -> None:
        print("Already stopped")


player = MusicPlayer(StoppedState())

player.play()    # Playing
player.play()    # Already playing
player.pause()   # Pausing
player.stop()    # Stopping
player.stop()    # Already stopped
```

**Python note**: The states create each other inline (`PausedState()`), which sidesteps C++'s circular-dependency dance. If states carry no data, a dict of handler functions or `match` statement is lighter; the class-based State pattern wins when states hold their own data (e.g., an `OrderState` storing who approved it).

---

### 16. Chain of Responsibility Pattern

**Purpose**: Pass a request along a **chain of handlers**; each handler decides to process it or forward it to the next.

**Use when**: Approval workflows, middleware stacks (Express, FastAPI, Django middleware), logging filters, support-tier escalation.

**C++**
```cpp
#include <iostream>
#include <memory>
#include <string>
using namespace std;

// Handler interface - links each handler to its successor
class Approver {
protected:
    shared_ptr<Approver> next;
public:
    void setNext(shared_ptr<Approver> n) { next = move(n); }
    virtual void approve(const string& employee, double amount) = 0;
    virtual ~Approver() {}
};

class Manager : public Approver {
public:
    void approve(const string& employee, double amount) override {
        if (amount <= 1000)
            cout << "Manager approved $" << amount << " for " << employee << endl;
        else if (next)
            next->approve(employee, amount);   // pass along the chain
    }
};

class Director : public Approver {
public:
    void approve(const string& employee, double amount) override {
        if (amount <= 10000)
            cout << "Director approved $" << amount << " for " << employee << endl;
        else if (next)
            next->approve(employee, amount);
    }
};

class CEO : public Approver {
public:
    void approve(const string& employee, double amount) override {
        cout << "CEO approved $" << amount << " for " << employee << endl;
    }
};

int main() {
    auto manager = make_shared<Manager>();
    auto director = make_shared<Director>();
    auto ceo = make_shared<CEO>();
    manager->setNext(director);   // build the chain
    director->setNext(ceo);

    manager->approve("Alice", 500);     // Manager approved $500 for Alice
    manager->approve("Bob", 5000);      // Director approved $5000 for Bob
    manager->approve("Carol", 50000);   // CEO approved $50000 for Carol
    return 0;
}
```

**Python**
```python
# Handler interface - links each handler to its successor
class Approver:
    def __init__(self) -> None:
        self._next: Approver | None = None

    def set_next(self, next_approver: "Approver") -> "Approver":
        self._next = next_approver
        return next_approver   # enables chaining: a.set_next(b).set_next(c)

    def approve(self, employee: str, amount: float) -> None:
        if self._next:
            self._next.approve(employee, amount)   # pass along the chain


class Manager(Approver):
    def approve(self, employee: str, amount: float) -> None:
        if amount <= 1_000:
            print(f"Manager approved ${amount} for {employee}")
        else:
            super().approve(employee, amount)


class Director(Approver):
    def approve(self, employee: str, amount: float) -> None:
        if amount <= 10_000:
            print(f"Director approved ${amount} for {employee}")
        else:
            super().approve(employee, amount)


class CEO(Approver):
    def approve(self, employee: str, amount: float) -> None:
        print(f"CEO approved ${amount} for {employee}")


manager = Manager()
manager.set_next(Director()).set_next(CEO())

manager.approve("Alice", 500)     # Manager approved $500 for Alice
manager.approve("Bob", 5000)      # Director approved $5000 for Bob
manager.approve("Carol", 50000)   # CEO approved $50000 for Carol
```

**Python note**: Web middleware is this pattern — a request flows through auth → logging → CORS → rate-limit → route handler, and unhandled requests fall off the end. An alternative functional form: a plain list of handlers walked with a `for` loop, first-one-that-handles wins (common in logging level filters).

---

## Interview Questions

### OOP Concepts
1. **What is the difference between class and object?**
   Class is a blueprint/template; object is an instance of the class with actual values.

2. **Explain encapsulation with an example.**
   Bundling data + methods, hiding data with `private`, exposing via public getters/setters.

3. **What is the difference between abstraction and encapsulation?**
   - **Encapsulation**: Hides data (implementation detail)
   - **Abstraction**: Hides complexity (interface design)

4. **What is the difference between function overloading and overriding?**
   - Overloading: same name, different params, compile-time
   - Overriding: same signature, virtual, runtime

5. **Why do we need virtual destructors?**
   To ensure derived class destructors run when deleting via base pointer. Without it → resource leak.

6. **What is the diamond problem?**
   When a class inherits from two classes that share a common ancestor → ambiguity. Solved with `virtual` inheritance.

7. **Can a constructor be virtual?** No. Virtual functions need vtable lookup which requires object existence; object doesn't exist during construction.

8. **Can a destructor be pure virtual?** Yes, but must still provide a definition (body).

9. **What is the difference between `struct` and `class`?**
   Struct members are `public` by default; class members are `private` by default. Otherwise identical.

10. **What is the rule of three/five/zero?** Explained above - define destructor, copy ctor, copy assignment together.

### Design Patterns
1. **When do you use Singleton? How do you make it thread-safe?** When you need exactly one instance: logging, config, DB connection. Thread-safe approaches in C++11+: **Meyers singleton** (function-local static - thread-safe by language guarantee, zero code), **lambda-factory** (same guarantee, but lets you run complex setup when building the instance - no `call_once` needed), or **explicit init/deinit** (deterministic lifetime when you can't rely on exit-time destruction). Avoid naive `mutex` locking every call and manual `new` (leaks). Many consider Singleton an anti-pattern - prefer dependency injection where possible.

2. **Factory vs Abstract Factory?** Factory: one method creating one product type. Abstract Factory: creates families of related products.

3. **Strategy vs State pattern?** Strategy: client picks algorithm, objects don't change behavior. State: object's behavior changes as its internal state changes.

4. **Decorator vs Adapter?** Decorator: adds behavior to existing interface (same interface). Adapter: converts interface to a different one.

5. **Observer use case?** Stock market notifications, event listeners, MVC (Model is Subject, Views are Observers).

6. **Composite vs Decorator - both wrap objects?** Composite wraps *many* children in a tree and treats leaves and branches uniformly ("operate on all"). Decorator wraps *exactly one* object to add behavior, keeping the same interface.

7. **Proxy vs Decorator vs Adapter?** All three wrap an object. **Proxy**: same interface, intent is *controlling access* (lazy, security, caching, remote). **Decorator**: same interface, intent is *adding behavior*. **Adapter**: *different* interface, intent is compatibility.

8. **Template Method vs Strategy?** Template Method varies *steps* via subclassing (compile-time, fixed skeleton, inheritance). Strategy swaps the *whole algorithm* via composition (runtime, no inheritance).

9. **What's the benefit of Chain of Responsibility?** The sender doesn't need to know which handler processes the request; handlers can be added/removed/reordered without touching the sender. Cost: a request may fall off the end unhandled, and debugging the flow is harder.

10. **When is the State pattern better than if/else on a state enum?** When each state has substantial per-state behavior/data or frequent transitions — if/else scatters state logic across methods, State centralizes it per class and makes new states additive (OCP).

### Clean Code
1. **What does DRY mean? When can it hurt?** Don't Repeat Yourself - single source of truth. It hurts when applied to code that only *looks* similar but changes for different reasons (premature abstraction).

2. **KISS vs YAGNI - difference?** KISS: keep solutions simple. YAGNI: don't build features you don't currently need. KISS is about *how* you build; YAGNI is about *what* you build.

3. **Explain the Law of Demeter.** An object should only talk to its immediate dependencies - no "train wrecks" like `a.getB().getC().doThing()`.

4. **High cohesion vs low coupling - which do you want and why?** High cohesion (things that belong together stay together) + low coupling (modules depend on abstractions, not each other's internals). Makes code testable, maintainable, and change-friendly.

5. **What's a "god class"?** A class with low cohesion that does everything - violations of SRP. Fix by splitting into focused classes.

---

## Cheat Sheet

### OOP Quick Reference

```
  Encapsulation → private members + public interface
  Abstraction   → pure virtual functions (= 0)
  Inheritance   → class Child : public Parent
  Polymorphism  → virtual + override (runtime)
               → overloading (compile time)

  virtual Function() = 0;   → pure virtual (abstract class)
  virtual ~Class();         → virtual destructor (ALWAYS if virtual)
  override                  → check at compile time (C++11)
  final                     → prevent overriding (C++11)
  protected                 → accessible in derived classes
```

### Design Patterns Summary

| Pattern | Type | Purpose | When to use |
|---------|------|---------|-------------|
| Singleton | Creational | One instance | Logging, config, DB |
| Factory | Creational | Create objects by type | Multiple similar types |
| Builder | Creational | Step-by-step construction | Many optional params |
| Prototype | Creational | Clone existing objects | Expensive creation, config presets |
| Adapter | Structural | Convert interfaces | Legacy integration |
| Decorator | Structural | Add behavior dynamically | Optional features |
| Facade | Structural | Simplify subsystem | Hide complexity |
| Composite | Structural | Tree of objects, one API | File systems, UI trees, org charts |
| Proxy | Structural | Surrogate controlling access | Lazy loading, caching, access control |
| Observer | Behavioral | Notify on state change | Events, pub/sub |
| Strategy | Behavioral | Swap algorithms | Sort, pricing, compression |
| Iterator | Behavioral | Sequential access without exposing internals | Collections, streams |
| Command | Behavioral | Encapsulate actions | Undo/redo, task queues |
| Template Method | Behavioral | Fixed skeleton, variable steps | Pipelines, framework hooks |
| State | Behavioral | Behavior changes with state | Players, order lifecycles, machines |
| Chain of Responsibility | Behavioral | Pass request through handlers | Middleware, approvals, logging |

### Clean Code Quick Reference

```
  DRY     → Don't Repeat Yourself (single source of truth)
  KISS    → Keep It Simple, Stupid (simplest working solution)
  YAGNI   → You Ain't Gonna Need It (don't build for the future)
  LoD     → Law of Demeter (don't talk to strangers)

  Coupling (between modules)  → want LOW
  Cohesion (within a module)  → want HIGH

  High cohesion + low coupling = maintainable code
```

---

*Last Updated: July 2026*
able code
```

---

*Last Updated: July 2026*
