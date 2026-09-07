// Splitwise (simplified) - expenses, shares, debt settlement
// (C++ twin of splitwise.py).
// Split strategies are pluggable (Strategy pattern); settle() greedily
// matches the biggest debtor against the biggest creditor.
#include <cassert>
#include <cmath>
#include <iostream>
#include <map>
#include <set>
#include <stdexcept>
#include <string>
#include <tuple>
#include <utility>
#include <vector>

struct User {
    std::string name;
    bool operator<(const User& other) const { return name < other.name; }
    bool operator==(const User& other) const { return name == other.name; }
};

using Shares = std::map<User, double>;

double round2(double value) { return std::round(value * 100.0) / 100.0; }

// Shared validation: the split must cover exactly the participants.
void CheckCoverage(const Shares& given, const std::vector<User>& participants) {
    std::set<User> given_keys;
    for (const auto& entry : given) given_keys.insert(entry.first);
    std::set<User> expected(participants.begin(), participants.end());
    if (given_keys != expected)
        throw std::invalid_argument("split must cover all participants");
}

// Validates and computes each participant's share of an expense.
class SplitStrategy {
public:
    virtual ~SplitStrategy() = default;
    virtual Shares shares(double amount, const std::vector<User>& participants) const = 0;
};

class EqualSplit : public SplitStrategy {
public:
    Shares shares(double amount, const std::vector<User>& participants) const override {
        double share = round2(amount / static_cast<double>(participants.size()));
        Shares result;
        for (const auto& user : participants) result[user] = share;
        // Remainder fix: give the rounding residual to the first participant
        // so the shares ALWAYS sum to the expense (no 0.01 drift).
        result[participants.front()] =
            round2(amount - share * static_cast<double>(participants.size() - 1));
        return result;
    }
};

class ExactSplit : public SplitStrategy {
public:
    explicit ExactSplit(Shares amounts) : amounts_(std::move(amounts)) {}

    Shares shares(double amount, const std::vector<User>& participants) const override {
        CheckCoverage(amounts_, participants);
        double sum = 0.0;
        for (const auto& entry : amounts_) sum += entry.second;
        if (round2(sum) != round2(amount))
            throw std::invalid_argument("exact amounts must sum to the expense");
        return amounts_;
    }

private:
    Shares amounts_;
};

class PercentSplit : public SplitStrategy {
public:
    explicit PercentSplit(Shares percents) : percents_(std::move(percents)) {}

    Shares shares(double amount, const std::vector<User>& participants) const override {
        CheckCoverage(percents_, participants);
        double total = 0.0;
        for (const auto& entry : percents_) total += entry.second;
        if (round2(total) != 100.0)
            throw std::invalid_argument("percents must sum to 100");
        Shares result;
        for (const auto& entry : percents_)
            result[entry.first] = round2(amount * entry.second / 100.0);
        // Same remainder fix as EqualSplit: apply the residual to the first.
        double sum_rest = 0.0;
        for (auto it = std::next(participants.begin()); it != participants.end(); ++it)
            sum_rest += result.at(*it);
        result[participants.front()] = round2(amount - sum_rest);
        return result;
    }

private:
    Shares percents_;
};

struct Expense {
    User paid_by;
    double amount;
    Shares shares;   // user -> their share
};

class BalanceSheet {
public:
    const Expense& add_expense(const User& paid_by, double amount,
                               const SplitStrategy& strategy,
                               const std::vector<User>& participants) {
        expenses_.push_back(Expense{paid_by, amount, strategy.shares(amount, participants)});
        return expenses_.back();
    }

    // Net position per user: positive = is owed, negative = owes.
    Shares balances() const {
        Shares net;   // ordered by name -> deterministic
        for (const auto& expense : expenses_) {
            net[expense.paid_by] += expense.amount;
            for (const auto& share : expense.shares) net[share.first] -= share.second;
        }
        Shares rounded;
        for (const auto& entry : net) rounded[entry.first] = round2(entry.second);
        return rounded;
    }

    // Greedily match the biggest debtor with the biggest creditor.
    // The rounding fix in the split strategies keeps balances summing to
    // zero, so this terminates; the residual guard handles any leftover
    // cent defensively instead of looping forever.
    std::vector<std::tuple<User, User, double>> settle() const {
        std::map<User, double> net;
        for (const auto& entry : balances())
            if (std::abs(entry.second) > 0.005) net[entry.first] = entry.second;

        std::vector<std::tuple<User, User, double>> transfers;
        while (!net.empty()) {
            if (net.size() == 1) {   // only a residual cent remains
                const auto& [user, value] = *net.begin();
                if (std::abs(value) <= 0.01) break;   // not worth a transfer
                throw std::invalid_argument("unresolved balance for " + user.name);
            }
            auto debtor = std::min_element(net.begin(), net.end(),
                                           [](const auto& a, const auto& b) {
                                               return a.second < b.second;
                                           })->first;
            auto creditor = std::max_element(net.begin(), net.end(),
                                             [](const auto& a, const auto& b) {
                                                 return a.second < b.second;
                                             })->first;
            double amount = round2(std::min(-net.at(debtor), net.at(creditor)));
            transfers.emplace_back(debtor, creditor, amount);
            net[debtor] += amount;
            net[creditor] -= amount;
            std::vector<User> settled;   // collect, then erase (don't invalidate iterators)
            for (const auto& entry : net)
                if (std::abs(entry.second) <= 0.005) settled.push_back(entry.first);
            for (const auto& user : settled) net.erase(user);
        }
        return transfers;
    }

private:
    std::vector<Expense> expenses_;
};

int main() {
    User alice{"Alice"}, bob{"Bob"}, carol{"Carol"};
    BalanceSheet sheet;

    // Alice pays 90 dinner split equally among all three
    sheet.add_expense(alice, 90.0, EqualSplit{}, {alice, bob, carol});
    // Bob pays 60 cab: 40 Bob, 20 Carol (exact)
    sheet.add_expense(bob, 60.0, ExactSplit{Shares{{bob, 40.0}, {carol, 20.0}}}, {bob, carol});
    // Carol pays 200 tickets: 50% Alice, 50% Carol
    sheet.add_expense(carol, 200.0, PercentSplit{Shares{{alice, 50.0}, {carol, 50.0}}},
                      {alice, carol});

    Shares net = sheet.balances();
    assert(net.at(alice) == -40.0);   // +90 -30 (dinner) -100 (tickets)
    assert(net.at(bob) == -10.0);     // -30 (dinner) +60 -40 (cab)
    assert(net.at(carol) == 50.0);    // -30 -20 +200 -100

    auto transfers = sheet.settle();
    assert(transfers.size() == 2);
    assert(std::get<0>(transfers[0]) == alice && std::get<1>(transfers[0]) == carol &&
           std::get<2>(transfers[0]) == 40.0);
    assert(std::get<0>(transfers[1]) == bob && std::get<1>(transfers[1]) == carol &&
           std::get<2>(transfers[1]) == 10.0);

    // The non-divisible case that used to infinite-loop: 10 split 3 ways.
    // EqualSplit must give the 0.01 remainder to the first participant, so
    // shares sum exactly to 10.00 and settle() terminates.
    BalanceSheet sheet2;
    sheet2.add_expense(alice, 10.0, EqualSplit{}, {alice, bob, carol});
    double sum = 0.0;
    for (const auto& entry : sheet2.balances()) sum += entry.second;
    assert(round2(sum) == 0.0);   // balances net to zero
    auto transfers2 = sheet2.settle();
    assert(transfers2.size() == 2);
    assert(std::get<0>(transfers2[0]) == bob && std::get<1>(transfers2[0]) == alice &&
           std::get<2>(transfers2[0]) == 3.33);
    assert(std::get<0>(transfers2[1]) == carol && std::get<1>(transfers2[1]) == alice &&
           std::get<2>(transfers2[1]) == 3.33);

    bool threw = false;   // exact split not covering everyone
    try {
        sheet.add_expense(alice, 100.0, ExactSplit{Shares{{alice, 50.0}}}, {alice, bob});
    } catch (const std::invalid_argument&) {
        threw = true;
    }
    assert(threw);

    std::cout << "Splitwise self-test passed" << std::endl;
    return 0;
}
