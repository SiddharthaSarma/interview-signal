# SOLID Principles - Complete Interview Guide

## Table of Contents
1. [Overview](#overview)
2. [S - Single Responsibility Principle](#s--single-responsibility-principle)
3. [O - Open/Closed Principle](#o--openclosed-principle)
4. [L - Liskov Substitution Principle](#l--liskov-substitution-principle)
5. [I - Interface Segregation Principle](#i--interface-segregation-principle)
6. [D - Dependency Inversion Principle](#d--dependency-inversion-principle)
7. [Pros and Cons of SOLID](#pros-and-cons-of-solid)
8. [Interview Questions](#interview-questions)
9. [Cheat Sheet](#cheat-sheet)

---

> **🖼️ Vue 3 examples**: The same five principles applied to components, composables, and provide/inject are covered in **[SOLID in Vue 3](solid-vue3.md)**

## Overview

```
  S - Single Responsibility    (one class, one job)
  O - Open/Closed              (open for extension, closed for modification)
  L - Liskov Substitution      (derived classes usable where base is expected)
  I - Interface Segregation    (many small interfaces > one big interface)
  D - Dependency Inversion     (depend on abstractions, not concretions)
```

---

## S - Single Responsibility Principle

**A class should have only ONE reason to change.**

**C++**
```cpp
// ❌ BAD: Employee class does everything
class Employee {
    string name;
    double salary;

    void calculatePay() { /* complex logic */ }
    void saveToDatabase() { /* DB code */ }
    void printReport() { /* report formatting */ }
    void sendEmail() { /* email code */ }
};

// ✅ GOOD: Each class has one responsibility
class Employee {
    string name;
    double salary;
    string getName() { return name; }
    double getSalary() { return salary; }
};

class PayCalculator {
public:
    double calculatePay(const Employee& e) { /* pay logic only */ }
};

class DatabaseManager {
public:
    void save(const Employee& e) { /* DB logic only */ }
};

class ReportPrinter {
public:
    void print(const Employee& e) { /* report logic only */ }
};

class EmailService {
public:
    void send(const Employee& e, const string& msg) { /* email only */ }
};
```

**Python**
```python
# ❌ BAD: Employee class does everything
class Employee:
    def __init__(self, name: str, salary: float):
        self.name = name
        self.salary = salary

    def calculate_pay(self): ...      # pay logic
    def save_to_database(self): ...   # DB code
    def print_report(self): ...       # report formatting
    def send_email(self, msg): ...    # email code


# ✅ GOOD: Each class has one responsibility
class Employee:
    def __init__(self, name: str, salary: float):
        self.name = name
        self.salary = salary

    @property
    def name(self):
        return self._name

    @name.setter
    def name(self, value):
        self._name = value


class PayCalculator:
    def calculate_pay(self, emp: Employee) -> float:
        # pay logic only
        ...


class DatabaseManager:
    def save(self, emp: Employee) -> None:
        # DB logic only
        ...


class ReportPrinter:
    def print(self, emp: Employee) -> None:
        # report logic only
        ...


class EmailService:
    def send(self, emp: Employee, msg: str) -> None:
        # email only
        ...
```

**Python note**: SRP applies the same, but Python's `@property` gives you getter/setter behavior without writing `getName()`/`setName()` methods — you keep the attribute-style API while controlling access. When methods are stubs, use `...` (Ellipsis) or `pass` as a placeholder body.

---

## O - Open/Closed Principle

**Classes should be open for extension but closed for modification.**

**C++**
```cpp
// ❌ BAD: Adding a new shape requires modifying calculateArea
class AreaCalculator {
public:
    double calculateArea(const string& type, double x, double y) {
        if (type == "circle") return 3.14 * x * x;
        else if (type == "rectangle") return x * y;
        // Adding "triangle" requires editing this function!
        // Every change risks breaking existing code
    }
};

// ✅ GOOD: Extend by adding new classes, never modify existing
class Shape {
public:
    virtual double area() const = 0;
    virtual ~Shape() {}
};

class Circle : public Shape {
    double radius;
public:
    Circle(double r) : radius(r) {}
    double area() const override { return 3.14 * radius * radius; }
};

class Rectangle : public Shape {
    double w, h;
public:
    Rectangle(double width, double height) : w(width), h(height) {}
    double area() const override { return w * h; }
};

// Adding a new shape = adding a new class, NOT touching existing code
class Triangle : public Shape {
    double base, height;
public:
    Triangle(double b, double h) : base(b), height(h) {}
    double area() const override { return 0.5 * base * height; }
};

double totalArea(const vector<Shape*>& shapes) {
    double total = 0;
    for (Shape* s : shapes) total += s->area();
    return total;  // works with ANY shape - open for extension
}
```

**Python**
```python
# ❌ BAD: Adding a new shape requires modifying calculate_area
class AreaCalculator:
    def calculate_area(self, shape_type: str, x: float, y: float) -> float:
        if shape_type == "circle":
            return 3.14 * x * x
        elif shape_type == "rectangle":
            return x * y
        # Adding "triangle" requires editing this function!
        # Every change risks breaking existing code


# ✅ GOOD: Extend by adding new classes, never modify existing
class Shape:
    def area(self) -> float:
        raise NotImplementedError


class Circle(Shape):
    def __init__(self, radius: float):
        self.radius = radius

    def area(self) -> float:
        return 3.14 * self.radius * self.radius


class Rectangle(Shape):
    def __init__(self, width: float, height: float):
        self.width = width
        self.height = height

    def area(self) -> float:
        return self.width * self.height


# Adding a new shape = adding a new class, NOT touching existing code
class Triangle(Shape):
    def __init__(self, base: float, height: float):
        self.base = base
        self.height = height

    def area(self) -> float:
        return 0.5 * self.base * self.height


def total_area(shapes: list[Shape]) -> float:
    return sum(s.area() for s in shapes)
    # works with ANY shape - open for extension
```

**Python note**: The idiomatic open/closed base class raises `NotImplementedError` (an "abstract-ish" contract) rather than using `abc` — either works; `abc.abstractmethod` is stricter. Duck typing means `total_area` accepts any object with an `area()` method, even one that never subclasses `Shape`.

---

## L - Liskov Substitution Principle

**Derived classes must be substitutable for their base classes without breaking behavior.**

**C++**
```cpp
// ❌ BAD: Rectangle/ Square violates LSP
class Rectangle {
public:
    virtual void setWidth(int w) { width = w; }
    virtual void setHeight(int h) { height = h; }
    int area() const { return width * height; }
protected:
    int width = 0, height = 0;
};

class Square : public Rectangle {
public:
    // Violates LSP! Changes contract of setWidth/setHeight
    void setWidth(int w) override { width = height = w; }
    void setHeight(int h) override { height = width = h; }
};

// This function breaks for Square:
void testArea(Rectangle& r) {
    r.setWidth(5);
    r.setHeight(4);
    if (r.area() != 20) {   // Square returns 16! Unexpected
        cout << "Violated LSP!" << endl;
    }
}

// ✅ GOOD: Square is not a subtype of Rectangle
// Instead, both inherit from a common abstract Shape
class Shape {
public:
    virtual int area() const = 0;
    virtual ~Shape() {}
};

class Rectangle : public Shape {
    int width, height;
public:
    Rectangle(int w, int h) : width(w), height(h) {}
    int area() const override { return width * height; }
};

class Square : public Shape {
    int side;
public:
    Square(int s) : side(s) {}
    int area() const override { return side * side; }
};

// Now both work correctly without surprising behavior
```

**Python**
```python
# ❌ BAD: Rectangle/Square violates LSP
class Rectangle:
    def __init__(self, width: int = 0, height: int = 0):
        self.width = width
        self.height = height

    def set_width(self, w: int) -> None:
        self.width = w

    def set_height(self, h: int) -> None:
        self.height = h

    def area(self) -> int:
        return self.width * self.height


class Square(Rectangle):
    def set_width(self, w: int) -> None:
        self.width = self.height = w      # Violates LSP! Changes the contract

    def set_height(self, h: int) -> None:
        self.height = self.width = h


# This function breaks for Square:
def test_area(r: Rectangle) -> None:
    r.set_width(5)
    r.set_height(4)
    if r.area() != 20:      # Square returns 16! Unexpected
        print("Violated LSP!")


# ✅ GOOD: Square is not a subtype of Rectangle
# Instead, both inherit from a common abstract Shape
class Shape:
    def area(self) -> int:
        raise NotImplementedError


class Rectangle(Shape):
    def __init__(self, width: int, height: int):
        self.width = width
        self.height = height

    def area(self) -> int:
        return self.width * self.height


class Square(Shape):
    def __init__(self, side: int):
        self.side = side

    def area(self) -> int:
        return self.side * self.side


# Now both work correctly without surprising behavior
```

**Python note**: LSP is about *behavioral* substitutability, not type checking — Python's duck typing makes the same mistake even easier to commit silently, because a `Square` will pass anywhere a `Rectangle` is expected at runtime. The `Square` overriding setters to keep both dimensions equal is the classic violation, in any language.

---

## I - Interface Segregation Principle

**Clients should not be forced to depend on interfaces they don't use.**

**C++**
```cpp
// ❌ BAD: One fat interface forces implementers to define unused methods
class Worker {
public:
    virtual void work() = 0;
    virtual void eat() = 0;
    virtual void sleep() = 0;
    virtual void code() = 0;       // not all workers code!
    virtual void drive() = 0;      // not all workers drive!
};

// A Robot must implement eat/sleep/code/drive - makes no sense

// ✅ GOOD: Segregated interfaces
class Workable {
public:
    virtual void work() = 0;
    virtual ~Workable() {}
};

class Eatable {
public:
    virtual void eat() = 0;
    virtual ~Eatable() {}
};

class Codable {
public:
    virtual void code() = 0;
    virtual ~Codable() {}
};

class HumanWorker : public Workable, public Eatable, public Codable {
public:
    void work() override { /* work */ }
    void eat() override { /* eat */ }
    void code() override { /* code */ }
};

class RobotWorker : public Workable {     // only implements what it needs
public:
    void work() override { /* work forever */ }
};
```

**Python**
```python
# ❌ BAD: One fat interface forces implementers to define unused methods
class Worker:
    def work(self): ...
    def eat(self): ...
    def sleep(self): ...
    def code(self): ...     # not all workers code!
    def drive(self): ...    # not all workers drive!
# A Robot must implement eat/sleep/code/drive - makes no sense


# ✅ GOOD: Segregated interfaces (mixin-style classes)
class Workable:
    def work(self): ...


class Eatable:
    def eat(self): ...


class Codable:
    def code(self): ...


class HumanWorker(Workable, Eatable, Codable):
    def work(self): ...     # human works
    def eat(self): ...      # human eats
    def code(self): ...     # human codes


class RobotWorker(Workable):     # only implements what it needs
    def work(self): ...          # works forever
```

**Python note**: Python has no interface keyword — segregation is achieved with small base classes used as **mixins** (multiple inheritance). There's no compile-time enforcement of "must implement"; a missing method only fails when called. `Protocol` (from `typing`) gives you structural subtyping for type checkers without inheritance:

```python
from typing import Protocol

class Workable(Protocol):
    def work(self) -> None: ...

class RobotWorker:               # no inheritance needed
    def work(self) -> None: ...  # structurally matches Workable
```

---

## D - Dependency Inversion Principle

**High-level modules should depend on abstractions, not low-level modules. Details should depend on abstractions.**

**C++**
```cpp
// ❌ BAD: NotificationService depends on concrete EmailSender
class EmailSender {
public:
    void sendEmail(string msg) { /* email logic */ }
};

class NotificationService {
private:
    EmailSender sender;   // tightly coupled!
public:
    void notify(string msg) {
        sender.sendEmail(msg);
        // To add SMS, must modify this class
    }
};

// ✅ GOOD: Depends on abstraction (interface)
class MessageSender {
public:
    virtual void send(string msg) = 0;
    virtual ~MessageSender() {}
};

class EmailSender : public MessageSender {
public:
    void send(string msg) override { /* email logic */ }
};

class SmsSender : public MessageSender {
public:
    void send(string msg) override { /* sms logic */ }
};

class PushSender : public MessageSender {
public:
    void send(string msg) override { /* push logic */ }
};

class NotificationService {
private:
    MessageSender& sender;   // depends on abstraction
public:
    NotificationService(MessageSender& s) : sender(s) {}
    void notify(string msg) { sender.send(msg); }
    // Adding new senders requires ZERO changes here
};

int main() {
    EmailSender email;
    NotificationService emailNotify(email);
    emailNotify.notify("Hello");

    PushSender push;
    NotificationService pushNotify(push);
    pushNotify.notify("Hello");
    return 0;
}
```

**Python**
```python
# ❌ BAD: NotificationService depends on concrete EmailSender
class EmailSender:
    def send_email(self, msg: str) -> None:
        ...  # email logic


class NotificationService:
    def __init__(self):
        self.sender = EmailSender()     # tightly coupled!

    def notify(self, msg: str) -> None:
        self.sender.send_email(msg)
        # To add SMS, must modify this class


# ✅ GOOD: Depends on abstraction
class MessageSender:
    def send(self, msg: str) -> None:
        raise NotImplementedError


class EmailSender(MessageSender):
    def send(self, msg: str) -> None:
        ...  # email logic


class SmsSender(MessageSender):
    def send(self, msg: str) -> None:
        ...  # sms logic


class PushSender(MessageSender):
    def send(self, msg: str) -> None:
        ...  # push logic


class NotificationService:
    def __init__(self, sender: MessageSender):   # inject the abstraction
        self.sender = sender

    def notify(self, msg: str) -> None:
        self.sender.send(msg)
    # Adding new senders requires ZERO changes here


email_notify = NotificationService(EmailSender())
email_notify.notify("Hello")

push_notify = NotificationService(PushSender())
push_notify.notify("Hello")
```

**Python note**: DIP is the same — inject the abstraction. Python's idiomatic DI is plain **constructor injection** (no framework needed). Thanks to duck typing, the "abstraction" can even be implicit: any object with a `send(msg)` method works, so tests can inject a fake sender without subclassing anything.

---

## Pros and Cons of SOLID

### Pros ✅

| Benefit | Explanation |
|---------|-------------|
| **Maintainability** | Small, focused classes are easier to read, understand, and modify |
| **Testability** | Dependency injection + single responsibilities make unit testing straightforward (mock the abstraction, not the concrete) |
| **Extensibility** | Open/Closed means adding features = adding classes, not editing existing ones |
| **Reduced coupling** | DIP + ISP keep modules decoupled, so changes ripple less |
| **Parallel development** | Teams can work on different classes simultaneously with fewer merge conflicts |
| **Code reuse** | SRP/ISP produce focused components that are naturally reusable |
| **Onboarding** | New devs can understand a small, well-named class faster than a god class |

### Cons ❌

| Drawback | Explanation |
|----------|-------------|
| **More classes** | Each principle pushes toward more, smaller classes → more files to manage |
| **Over-abstraction** | Following DIP/ISP blindly can produce interfaces for everything, even single implementations |
| **Boilerplate** | Dependency injection, factories, and wiring add boilerplate that can obscure the actual logic |
| **Premature complexity** | A small script with one implementation doesn't need interfaces — SOLID there is over-engineering (YAGNI conflict) |
| **Indirection** | Tracing execution through interfaces + DI containers is harder than reading a direct call |
| **Performance overhead** | Virtual dispatch and abstraction layers add minor runtime costs (rarely the bottleneck, but real) |
| **Team discipline** | Half-applied SOLID is worse than none — inconsistent abstraction makes code confusing |

### When SOLID helps vs hurts

```mermaid
flowchart TD
    subgraph Valuable["SOLID is valuable"]
        V1["✓ Large codebases"]
        V2["✓ Long-lived projects"]
        V3["✓ Multiple developers"]
        V4["✓ Tested code"]
        V5["✓ Frequently changing requirements"]
    end
    subgraph Overkill["SOLID is overkill"]
        O1["✗ Small scripts"]
        O2["✗ Prototypes"]
        O3["✗ One-off tools"]
        O4["✗ Single implementation"]
        O5["✗ Performance-critical hot paths"]
    end
```

**Balanced take (interview-worthy)**: SOLID is a set of *guidelines*, not laws. Apply the principles that solve a real problem; ignore the ones that add complexity without payoff. The goal is maintainable code, not perfectly "SOLID" code — they're a means, not an end.

---

## Interview Questions

1. **What does SOLID stand for?** Single Responsibility, Open/Closed, Liskov Substitution, Interface Segregation, Dependency Inversion.

2. **Give an example of Open/Closed violation.** Modifying an existing function with if/else for each new type.

3. **How does Liskov's substitution relate to Square/Rectangle?** The classic violation - Square doesn't preserve Rectangle's width/height contract.

4. **Why prefer dependency injection?** Decouples classes, makes testing easier (mock dependencies), follows Dependency Inversion.

---

## Cheat Sheet

### SOLID Mnemonic

```
  S - Single job per class
  O - Open for extension, Closed for modification
  L - Substitutable derived classes
  I - Small focused interfaces
  D - Depend on abstractions
```
