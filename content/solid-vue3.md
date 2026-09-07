# SOLID in Vue 3 - Frontend Interview Guide

## Table of Contents
1. [Why SOLID Matters in Vue](#why-solid-matters-in-vue)
2. [S - Single Responsibility Principle](#s--single-responsibility-principle)
3. [O - Open/Closed Principle](#o--openclosed-principle)
4. [L - Liskov Substitution Principle](#l--liskov-substitution-principle)
5. [I - Interface Segregation Principle](#i--interface-segregation-principle)
6. [D - Dependency Inversion Principle](#d--dependency-inversion-principle)
7. [Putting It Together: A Feature Folder](#putting-it-together-a-feature-folder)
8. [Pros and Cons of SOLID in Vue](#pros-and-cons-of-solid-in-vue)
9. [Interview Questions](#interview-questions)
10. [Cheat Sheet](#cheat-sheet)

---

## Why SOLID Matters in Vue

SOLID was coined for class-based OOP, but the ideas translate directly to Vue's building blocks:

| Principle | Vue 3 construct |
|-----------|-----------------|
| **S**ingle Responsibility | One component = one job; extract logic into **composables** |
| **O**pen/Closed | Extend via **props, slots, dynamic components** — not by editing |
| **L**iskov Substitution | A child component must honor the **props/emits (v-model) contract** |
| **I**nterface Segregation | Small **props + emits** interfaces, focused composables |
| **D**ependency Inversion | **provide/inject** and composable arguments over hard-coded imports |

In Vue, the "class" is often a **component** and the "interface" is the **props/emits contract**. The unit of abstraction shifts, the principles don't.

---

## S - Single Responsibility Principle

**A component or composable should have only ONE reason to change.**

### ❌ BAD: One component does fetching, formatting, filtering, and rendering

```html
<!-- UserDashboard.vue — a god component -->
<script setup>
import { ref, computed, onMounted } from 'vue'

const users = ref([])
const loading = ref(true)
const error = ref(null)
const search = ref('')

// reason to change #1: data source changes (endpoint, auth, caching)
onMounted(async () => {
  try {
    const res = await fetch('/api/users')
    users.value = await res.json()
  } catch (e) {
    error.value = e
  } finally {
    loading.value = false
  }
})

// reason to change #2: formatting rules change
const formatDate = (iso) =>
  new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short' })

// reason to change #3: filtering rules change
const filtered = computed(() =>
  users.value.filter((u) => u.name.toLowerCase().includes(search.value.toLowerCase()))
)
</script>

<template>
  <input v-model="search" placeholder="Search users" />
  <p v-if="loading">Loading...</p>
  <p v-else-if="error">Something went wrong</p>
  <ul v-else>
    <li v-for="u in filtered" :key="u.id">
      {{ u.name }} — joined {{ formatDate(u.createdAt) }}
    </li>
  </ul>
</template>
```

### ✅ GOOD: Composables own logic, components own rendering

```js
// composables/useUsers.js — one job: provide user data
import { ref, onMounted } from 'vue'

export function useUsers() {
  const users = ref([])
  const loading = ref(true)
  const error = ref(null)

  onMounted(async () => {
    try {
      const res = await fetch('/api/users')
      users.value = await res.json()
    } catch (e) {
      error.value = e
    } finally {
      loading.value = false
    }
  })

  return { users, loading, error }
}
```

```js
// utils/format.js — one job: date formatting
export const formatDate = (iso) =>
  new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short' })
```

```js
// composables/useUserSearch.js — one job: filtering
import { ref, computed } from 'vue'

export function useUserSearch(users) {
  const search = ref('')
  const results = computed(() =>
    users.value.filter((u) => u.name.toLowerCase().includes(search.value.toLowerCase()))
  )
  return { search, results }
}
```

```html
<!-- UserDashboard.vue — one job: layout and composition -->
<script setup>
import { useUsers } from '../composables/useUsers'
import { useUserSearch } from '../composables/useUserSearch'
import UserList from '../components/UserList.vue'

const { users, loading, error } = useUsers()
const { search, results } = useUserSearch(users)
</script>

<template>
  <input v-model="search" placeholder="Search users" />
  <UserList :users="results" :loading="loading" :error="error" />
</template>
```

**Interview soundbite**: The component now only changes when *layout* changes. Data, formatting, and filtering each change for their own reasons — and each is independently testable and reusable.

---

## O - Open/Closed Principle

**Components should be open for extension but closed for modification.**

### ❌ BAD: Adding a variant means editing the component

```html
<!-- BaseButton.vue -->
<script setup>
const props = defineProps({ type: String, label: String })
</script>

<template>
  <button :class="type === 'primary' ? 'btn-primary' : type === 'danger' ? 'btn-danger' : 'btn-default'">
    {{ label }}
    <!-- every new variant/icon/loading state means editing this template -->
  </button>
</template>
```

### ✅ GOOD: Variants via props, content via slots

```html
<!-- BaseButton.vue — new variants and content require NO changes here -->
<script setup>
defineProps({
  variant: { type: String, default: 'default' } // 'default' | 'primary' | 'danger' | 'ghost'...
})
</script>

<template>
  <button class="btn" :class="`btn-${variant}`">
    <slot /> <!-- content is the caller's decision: text, icon, spinner -->
  </button>
</template>
```

```html
<!-- Callers extend without touching BaseButton.vue -->
<BaseButton variant="primary">Save</BaseButton>
<BaseButton variant="danger">
  <IconTrash /> Delete <Badge count="3" />
</BaseButton>
```

**Extension points in Vue** (each is an OCP mechanism):

- **Props** — extend behavior with values instead of `if/else` branches in code you don't own.
- **Slots** (default, named, scoped) — extend rendering; the parent injects markup the child never needs to know about.
- **Dynamic components** (`<component :is>`) — extend by *registering* new types, not by editing logic:

```html
<!-- FieldRenderer.vue: a new field type = one registry entry, zero edits to this file's flow -->
<script setup>
import { computed } from 'vue'
import TextInput from './TextInput.vue'
import SelectInput from './SelectInput.vue'
import FallbackInput from './FallbackInput.vue'

const props = defineProps({ field: Object })
const registry = { text: TextInput, select: SelectInput }
const resolved = computed(() => registry[props.field.type] ?? FallbackInput)
</script>

<template>
  <component :is="resolved" :field="field" />
</template>
```

---

## L - Liskov Substitution Principle

**Any component must be substitutable wherever its base contract is expected — without surprises.**

In Vue the "contract" is the **props + emits interface** (especially `v-model` = `modelValue` prop + `update:modelValue` emit). A specialized component that silently breaks that contract violates LSP.

### ❌ BAD: A "helpful" substitution that mutates parent state

```html
<!-- CountrySelect.vue — expected to be a drop-in replacement for BaseSelect -->
<script setup>
import { watch } from 'vue'

const props = defineProps({
  modelValue: String,   // same contract as BaseSelect...
  options: Array
})
const emit = defineEmits(['update:modelValue'])

watch(() => props.options, (opts) => {
  // ...but auto-selects on load! Parents using BaseSelect never saw this behavior
  if (opts.length && !opts.some((o) => o.code === props.modelValue)) {
    emit('update:modelValue', opts[0].code)   // parent's form data changed out of nowhere
  }
})
</script>

<template>
  <select :value="modelValue" @change="emit('update:modelValue', $event.target.value)">
    <option v-for="o in options" :key="o.code" :value="o.code">{{ o.name }}</option>
  </select>
</template>
```

A form component that was tested with `BaseSelect` now saves "US" to the server before the user ever touched the field.

### ✅ GOOD: Keep the contract; opt-in behavior via props

```html
<!-- ✅ Same v-model contract as BaseSelect, no hidden side effects -->
<script setup>
const props = defineProps({
  modelValue: String,
  options: Array,
  autoSelectFirst: { type: Boolean, default: false }   // caller opts in explicitly
})
const emit = defineEmits(['update:modelValue'])

import { watch } from 'vue'
watch(() => props.options, (opts) => {
  if (props.autoSelectFirst && opts.length && !opts.some((o) => o.code === props.modelValue)) {
    emit('update:modelValue', opts[0].code)
  }
})
</script>

<template>
  <select :value="modelValue" @change="emit('update:modelValue', $event.target.value)">
    <option v-for="o in options" :key="o.code" :value="o.code">{{ o.name }}</option>
  </select>
</template>
```

### The same rule applies to composables

```js
// ❌ BAD: useCachedUsers breaks useUsers' return contract (renamed keys!)
// Consumers destructure { users, loading, error } — this silently breaks them
export function useCachedUsers(key) {
  return { data: cached(key), isLoading: false }   // different names, different semantics
}

// ✅ GOOD: same contract, only behavior differs
export function useCachedUsers(key) {
  const users = ref([])
  const loading = ref(false)
  const error = ref(null)
  // ...same shape: { users, loading, error }
  return { users, loading, error }
}
```

**Interview soundbite**: Vue has almost no classical inheritance, so LSP shows up as *contract fidelity* — props in, emits out, same semantics. The moment a wrapper adds side effects callers can't predict, tests written against the base break.

---

## I - Interface Segregation Principle

**Consumers shouldn't be forced to depend on props/emits/API they don't use.**

### ❌ BAD: One fat component and one fat composable

```html
<!-- ❌ Every caller must learn a 20-prop interface even when rendering 10% of it -->
<UserCard
  :user="user"
  :permissions="perms"
  :billing="billing"
  :activity="activity"
  :show-billing="false"
  :show-permissions="false"
  :show-activity="false"
  @billing-action="onBilling"
  @permission-change="onPerms"
/>
```

```js
// ❌ One composable fetching everything — every consumer pulls the whole blob
export function useUser(userId) {
  const profile = fetchProfile(userId)
  const permissions = fetchPermissions(userId)
  const billing = fetchBilling(userId)
  const activity = fetchActivity(userId)
  return { profile, permissions, billing, activity, refreshAll }
}
```

### ✅ GOOD: Small, focused interfaces you compose

```js
// ✅ Consumers depend only on the slice they need
export function useUserProfile(userId) { /* profile only */ }
export function useUserPermissions(userId) { /* permissions only */ }
export function useUserBilling(userId) { /* billing only */ }
```

```html
<!-- ✅ Each card has a tiny interface; the page composes what it needs -->
<UserSummaryCard :user="user" />
<PermissionCard v-if="canViewPerms" :user-id="user.id" />
```

**Rules of thumb**:

- **Props**: if a component takes 10+ props (or many `show-*` booleans), it's doing several jobs — split it (SRP) so each piece has few props (ISP).
- **Emits**: declare only events that are genuinely part of that component's contract — don't re-emit a parent's entire event bus.
- **Composables**: split by *reason to change*, not by data source. One function per concern beats `useEverything()`.

---

## D - Dependency Inversion Principle

**Components/composables should depend on abstractions. Concrete implementations are bound at the composition root.**

### The abstraction: an injection token

```js
// tokens.js — the "interface": components know the token, never the concrete class
export const ApiClientKey = Symbol('ApiClient')
```

### The details: concrete implementations

```js
// httpApi.js — production detail
export class HttpApiClient {
  async getUsers() {
    const res = await fetch('/api/users')
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return res.json()
  }
}
```

```js
// mockApi.js — dev/test detail, same shape
export class MockApiClient {
  async getUsers() {
    return [{ id: 1, name: 'Ada', createdAt: '2024-01-15' }]
  }
}
```

### The composition root: bind details exactly once

```js
// main.js — the only place that knows which implementation is in play
import { createApp } from 'vue'
import App from './App.vue'
import { ApiClientKey } from './tokens'
import { HttpApiClient } from './httpApi'
// import { MockApiClient } from './mockApi'  // swap one line for local dev

createApp(App)
  .provide(ApiClientKey, new HttpApiClient())
  .mount('#app')
```

### Consumers depend on the abstraction

```js
// composables/useUsers.js — inject the abstraction, not a concrete client
import { ref, onMounted, inject } from 'vue'
import { ApiClientKey } from '../tokens'

export function useUsers() {
  const api = inject(ApiClientKey)        // could be HttpApiClient OR MockApiClient
  const users = ref([])
  const loading = ref(true)
  const error = ref(null)

  onMounted(async () => {
    try {
      users.value = await api.getUsers()
    } catch (e) {
      error.value = e
    } finally {
      loading.value = false
    }
  })

  return { users, loading, error }
}
```

### Testability is the payoff

```js
// UsersPage.spec.js — swap the detail, zero changes to the component
import { mount } from '@vue/test-utils'
import UsersPage from './UsersPage.vue'
import { ApiClientKey } from '../tokens'

const mockApi = { getUsers: async () => [{ id: 1, name: 'Test', createdAt: '2024-01-01' }] }

mount(UsersPage, {
  global: { provide: { [ApiClientKey]: mockApi } }
})
```

**Related Vue patterns**:

- **Composable arguments** are constructor injection: `useUsers(api)` instead of `useUsers()` reaching for `fetch` internally.
- **Pinia stores** play the same role at app scale — components depend on the store's *interface* (`state`/`getters`/`actions`), while the store wraps the data source.

---

## Putting It Together: A Feature Folder

```mermaid
flowchart TD
    A["main.js<br/>(composition root)"] -->|"provide"| B["ApiClientKey<br/>(injection token = abstraction)"]
    C["HttpApiClient"] -.->|"implements"| B
    D["MockApiClient"] -.->|"implements"| B
    E["UsersPage.vue<br/>(layout + composition)"] --> F["useUsers()<br/>(composable)"]
    F -->|"inject"| B
    E --> G["UserList.vue<br/>(presentational)"]
```

```text
src/features/users/
├── tokens.js                  # DIP: abstraction (injection key)
├── api/httpApi.js             # DIP: concrete detail, bound in main.js
├── composables/
│   ├── useUsers.js            # SRP: data fetching
│   └── useUserSearch.js       # SRP: filtering logic
├── components/
│   ├── UserList.vue           # SRP + ISP: presentation, small props interface
│   └── BaseButton.vue         # OCP: variants via props, content via slots
└── views/
    └── UsersPage.vue          # wires composables to components (thin layer)
```

Dependency direction: **views → composables → abstraction ← details**. Details depend on abstractions, never the reverse — that's DIP applied to a frontend codebase.

---

## Pros and Cons of SOLID in Vue

### Pros ✅

| Benefit | Explanation |
|---------|-------------|
| **Testability** | Injected API clients + focused composables = mount a component with mocks, no network |
| **Reusability** | `useUsers()` works across pages; `BaseButton` works across apps |
| **Onboarding** | A new dev reads small files with single purposes instead of one 800-line SFC |
| **Safer refactors** | Contracts (props/emits) make breaking changes visible; TypeScript/props validation catches drift |
| **Parallel work** | Teams own components/composables independently — fewer merge conflicts |

### Cons ❌

| Drawback | Explanation |
|----------|-------------|
| **Prop drilling tax** | Over-splitting creates deep prop chains — sometimes a store or `provide/inject` is simpler |
| **Abstraction overhead** | Injection tokens + adapter classes for a 200-line app is ceremony, not architecture |
| **Fragmentation** | Too many tiny composables makes data flow hard to trace ("where does this state live?") |
| **Team discipline** | Half-applied SOLID (one god component among 20 split ones) is worse than a consistent baseline |

**Balanced take (interview-worthy)**: In Vue, apply SOLID at the *feature* level and relax it inside small, private components. A leaf component with hardcoded text is fine; a shared component or composable with two consumers already earns an abstraction.

---

## Interview Questions

1. **How does SRP map to Vue components?** One component = one reason to change. Extract data fetching, formatting, and filtering into composables/utils so the SFC only handles layout and composition.

2. **Name three OCP mechanisms in Vue.** Props (behavior variants), slots (rendering injection), dynamic components with a registry (`<component :is>`) — all extend without editing the source component.

3. **What is the "contract" in LSP for Vue?** The props/emits interface — especially `v-model` (`modelValue` + `update:modelValue`). A specialized component must not add unpredictable side effects (e.g., auto-emitting on load) or rename composable return keys.

4. **How do you spot an ISP violation in Vue?** Components with many `show-*` boolean props or 10+ props, and composables returning everything (`useUser()` returning profile + billing + activity). Split by concern.

5. **How does Vue implement dependency injection?** `provide/inject` with a Symbol token as the abstraction. Concrete implementations are provided at the composition root (`main.js`); consumers `inject` and stay decoupled. Tests override via `global.provide`.

6. **Why is `v-model` a good LSP example?** `v-model` is pure contract: `modelValue` prop in, `update:modelValue` event out. Any wrapper breaking the timing or shape of that emit breaks every parent built against the base component.

7. **When would you NOT apply SOLID in Vue?** Small apps, prototypes, and leaf components used once. Abstraction earns its keep only when there are multiple implementations or real variation (YAGNI).

---

## Cheat Sheet

### SOLID → Vue Mnemonic

```
  S - One SFC = one job; logic lives in composables
  O - Extend with props + slots + <component :is>, not edits
  L - Keep the props/emits (v-model) contract sacred
  I - Few props, few emits, focused composables
  D - provide/inject tokens; bind concrete classes in main.js
```

### Quick Reference

```
  Composable          → use*() function returning refs — SRP unit for logic
  Composition root    → main.js — the only place that wires details (DIP)
  Injection token     → Symbol('ApiClient') — the "interface" (DIP)
  v-model             → modelValue + update:modelValue — the contract (LSP)
  <component :is>     → registry-based extension (OCP)
  Scoped slots        → let the parent extend rendering (OCP)
  global.provide      → swap details in tests (DIP payoff)
```
