# Project Guide (`shamy` / `nesting`)

This document is the single source of truth for agents working on this repository. Read it first to understand the project's purpose, architecture, and business logic.

---

## 1. Core Idea & Ideology

This backend powers a **collaborative group food-ordering platform** designed to make ordering food together effortless:

1. **Order Creation**: A user (the **creator**) opens a group order, specifying restaurant details (`restaurantName`, `restaurantPhone`, `menuUrl`, `menuImageUrl`), visibility (`PUBLIC` or `VIP`), item-privacy (`hideParticipantItems`), fees/discounts (`deliveryFee`, `serviceFee`, `discount`), and an optional **deadline** (timeout).
2. **Joining & Ordering**: Other users join as **participants** and add/edit/remove their items while the order is `OPEN` (and before the deadline).
3. **Timeout / Locking & Pickup Hero**: Every 30 seconds, a scheduled job checks expired `OPEN` orders, auto-assigns a **pickup hero** (if none is set), and locks the order (`LOCKED`) so no further item changes happen while ordering from the restaurant (`ORDERED`). Creators/admins can also lock manually or randomly pick a hero (`POST /orders/:id/pick-hero`, excluding the creator).
4. **Arrival & Post-Order Details**: Once the food arrives (`DELIVERED`), the creator/admin/pickup hero broadcasts a live arrival notification (`POST /orders/:id/arrived`) to all participants, tracks upfront payers (`OrderFrontPayer`), and moves the order to `SETTLING` → `COMPLETED` with bill splitting, change tracking, and payment confirmations.

---

## 2. Tech Stack & Runtime Setup

- **Framework**: NestJS 12 (`@nestjs/common`, `@nestjs/core`, `@nestjs/platform-express`)
- **Language**: TypeScript (`NodeNext` ESM modules — always use `.js` extensions in relative imports)
- **Database & ORM**: PostgreSQL + Prisma 6 (`prisma/schema.prisma`, `STORAGE_URL` env var; models use soft-delete `deleted_at`)
- **Auth**: JWT (`@nestjs/jwt`, `passport-jwt`) with access + refresh tokens (`JwtAuthGuard`, `OptionalJwtAuthGuard`, `JwtRefreshGuard`)
- **Real-time & Scheduling**: Socket.IO (`NotificationsGateway` via `@nestjs/websockets`) and `@nestjs/schedule` (`ScheduleModule.forRoot()`)
- **Uploads**: Multer (`@nestjs/platform-express`, `multer`) for menu images/PDFs (max 10MB; saved to `./uploads` locally and served at `/uploads/`, or `/tmp/uploads` when `process.env.VERCEL` is set)
- **Validation & CORS**: Global `ValidationPipe({ transform: true, whitelist: true })` and permissive CORS enabled in `src/main.ts`
- **Linting & Testing**: `oxlint` (`--type-aware`), Jest (`--experimental-vm-modules`; `test/` currently has no test files)

---

## 3. Project Structure

```text
src/
├── app.module.ts                  # Root module (ScheduleModule + all feature modules)
├── main.ts                        # Bootstrap, CORS, ValidationPipe, static /uploads/ serving
├── auth/                          # Register, login, profile (/auth/me), JWT refresh (/auth/refresh)
├── users/                         # User search, lookup, profile updates (InstaPay handle, phone number)
├── orders/                        # Core domain: orders, items, participants, co-admins, hero, front-payers, bills, reimbursements, deadline cron
├── notifications/                 # REST notifications + Socket.IO gateway (order rooms, user rooms, live broadcasts)
├── uploads/                       # Menu image/PDF upload endpoint (POST /uploads/menu)
├── prisma/                        # PrismaService (PostgreSQL connection lifecycle)
└── common/                        # JwtAuthGuard, OptionalJwtAuthGuard, JwtRefreshGuard, @CurrentUser()
prisma/
└── schema.prisma                  # PostgreSQL models, enums, and relations
```

---

## 4. Core Domain & Business Logic

### Order Lifecycle (`OrderStatus`)
- `DRAFT` → `OPEN` → `LOCKED` → `ORDERED` → `DELIVERED` → `SETTLING` → `COMPLETED` (or `CANCELLED`)
- **Automatic Deadline Cron** (`orders.service.ts` `handleDeadlineChecks`, `@Cron(CronExpression.EVERY_30_SECONDS)`): Finds `OPEN` orders with `deadline <= now`, auto-assigns a `pickupHeroId` if unset, updates status to `LOCKED`, and emits `order_locked` (`reason: 'DEADLINE_REACHED'`) + `status_changed`.

### Visibility & Privacy
- **`OrderVisibility`**: `PUBLIC` (visible/joinable by authenticated users) or `VIP` (protected by `vipPassword` and/or `vipInviteCode`).
- **`hideParticipantItems`**: When enabled, hides other participants' items from non-creator/non-admin users.

### Roles & Collaboration
- **Creator** (`creatorId`): Owns the order, manages metadata, fees, deadlines, status transitions, and co-admins.
- **Order Admins** (`OrderAdmin`): Co-admins assigned to help manage an order (`POST / DELETE /orders/:id/admins`).
- **Pickup Hero** (`pickupHeroId`): User designated (manually or randomly via `POST /orders/:id/pick-hero`, excluding the creator) to receive/pick up the order.
- **Participants** (`OrderParticipant`): Users who join (`POST /orders/:id/join`) and manage their `OrderItem`s while open.
- **Front Payers** (`OrderFrontPayer`): Users who paid upfront to the delivery driver (`POST / GET /orders/:id/front-payers`).

### Real-Time Events & Notifications (`NotificationsGateway`)
- **Socket.IO Rooms**: Clients emit `register_user` (joins room `<userId>`) and `join_order` (joins room `order_<id>`).
- **Order & Global Events**: `order_created`, `order_updated`, `order_locked`, `status_changed`, `pickup_hero_selected`, `order_arrived`, `order_settling`, `item_added`, `item_updated`, `item_removed`, `participant_joined`, `participant_left`, `admin_assigned`, `admin_removed`, `front_payer_added`, `payment_submitted`, `change_returned`, `payment_confirmed`, and `new_notification`.
- **Arrival Broadcast** (`POST /orders/:id/arrived`): Emits `order_arrived` via WebSocket and persists `Notification` rows for participants.

### Settlement & Bills
- **Bill Breakdown** (`GET /orders/:id/bills`): Available when status is `SETTLING` or `COMPLETED` (splits item totals with `deliveryFee`, `serviceFee`, and `discount`).
- **Payment Submission** (`POST /orders/:id/pay-cash`): Participant records payment with `PaymentMethod` (`CASH`, `INSTAPAY`, `VODAFONE_CASH`, `ONLINE`), `amountGiven`, `changeDue`, and optional `transactionReference`.
- **Change & Confirmation**: Creator/admins/receivers mark change returned (`POST /orders/:id/reimbursements/:participantId/return-change`) and confirm receipt (`POST /orders/:id/reimbursements/:participantId/confirm`).
- **`ReimbursementStatus`**: `PENDING` → `PAID_BY_PARTICIPANT` → `CONFIRMED`.

---

## 5. Agent Workflow & Verification Commands

When making changes:
1. Keep relative imports using `.js` extensions (`NodeNext` module resolution).
2. Avoid `npx` in PowerShell if execution policy blocks `.ps1` scripts; invoke local binaries via `node`:
   - Typecheck: `node ./node_modules/typescript/bin/tsc --noEmit`
   - Build: `node ./node_modules/@nestjs/cli/bin/nest.js build`
   - Lint: `node ./node_modules/oxlint/bin/oxlint --type-aware src/ test/`
   - Prisma generate (after schema changes): `node ./node_modules/prisma/build/index.js generate`
