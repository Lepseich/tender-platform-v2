  # Business Rules & Domain Logic (`RULES.md`)

  This document defines the domain rules, financial constraints, role permissions, lazy state transitions, moderation edge cases, and data integrity policies for the Reverse Auction / Tender Platform.

  ---

  ## 1. Monetary Values & Bidding Step Rules

  * **Storage Unit:** All monetary values (`Tender.budget`, `Bid.amount`) are stored, processed, and displayed strictly as **whole UAH** (`Int` type). Subunits (kopiykas) are not used.
  * **Minimum Value:** Every tender budget and bid amount must be a positive integer (`>= 1 UAH`).
  * **First Bid Rule:** When a tender has no active (`PENDING`, non-hidden) bids, the first bid must not exceed the initial tender budget: `newBid.amount <= tender.budget`.
  * **95% Step-Down Rule (Subsequent Bids):** Each subsequent bid must be at least 5% lower than the current lowest active (`PENDING`, non-hidden) bid (`currentMin`), rounded down (`Math.floor(currentMin * 0.95)`).
  * **Integer-Only Calculation:** To prevent floating-point precision errors, all step-down checks must use integer arithmetic: `newBid.amount * 100 <= currentMin * 95`.
    * *Example:* If `currentMin` is `1001 UAH`, the highest valid next bid is `950 UAH` (`950 * 100 <= 1001 * 95` -> `95000 <= 95095` is valid; `95100 <= 95095` is rejected).
  * **Edge Case — Price Floor (`1 UAH`):** If `currentMin` reaches `1 UAH`, `floor(1 * 0.95)` equals `0 UAH`, violating the minimum allowed bid (`>= 1 UAH`). The tender reaches its **price floor**: no further bids can be placed, and the `COMPANY` must either accept the `1 UAH` bid, reject it, or wait for the deadline auto-award.

  ---

  ## 2. Registration & Role Permission Matrix

  ### Registration & Role Assignment Rules
  * **Self-Registration Restriction:** The public registration endpoint strictly accepts only `USER` or `COMPANY` roles. Attempting to pass `MODERATOR` or `ADMIN` during registration is rejected with `403 Forbidden`.
  * **Admin Provisioning:** `ADMIN` accounts are created exclusively via manual database seeding or direct DB access.
  * **Moderator Provisioning:** Only an `ADMIN` can promote a `USER` to `MODERATOR` or revoke the role.

  ### Permission Matrix

  | Action / Resource | `USER` | `COMPANY` | `MODERATOR` | `ADMIN` |
  | :--- | :---: | :---: | :---: | :---: |
  | Edit own profile (`username`, `avatar`, `bio`) | Yes | Yes | Yes | Yes |
  | Read & mark own notifications as read | Yes | Yes | Yes | Yes |
  | View open, non-hidden tenders | Yes | Yes | Yes | Yes |
  | View hidden tenders / bids (`hiddenAt != null`) | No | No | Yes | Yes |
  | Create a new tender | No | Yes | No | No |
  | Edit own `OPEN` tender (`description`, extend `deadline`) | No | Yes (own) | No | No |
  | Edit `Tender.budget` or shorten `deadline` | No | No | No | No |
  | Cancel own `OPEN` tender (before award) | No | Yes (own) | No | No |
  | Place a bid on an `OPEN` tender | Yes | No* | No | No |
  | Withdraw / cancel own `PENDING` bid | No** | No | No | No |
  | Accept a bid (`winningBid`) before deadline | No | Yes (own) | No | No |
  | Reject an individual `PENDING` bid | No | Yes (own) | No | No |
  | Soft-hide tender or bid (`hiddenAt`) | No | No | Yes | Yes |
  | Restore hidden bid (`hiddenAt = null`) while tender is `OPEN` | No | No | Yes | Yes |
  | View full user list & assign/revoke `MODERATOR` | No | No | No | Yes |
  | Soft-delete own account (`User.deletedAt`) | Yes (own) | Yes (own) | No | Yes (own***) |
  | Soft-delete any other user account (`User.deletedAt`) | No | No | No | Yes*** |
  | Hard-delete records from database | No | No | No | No |

  *\*Note 1: `COMPANY`, `MODERATOR`, and `ADMIN` roles cannot place bids. `MODERATOR` and `ADMIN` do not create tenders or accept/reject bids.*  
  *\*\*Note 2: Once placed, a bid cannot be withdrawn by the bidder (`USER`).*  
  *\*\*\*Note 3: The last remaining active `ADMIN` account in the system cannot be soft-deleted (`409 Conflict`).*

  ---

  ## 3. Tender Editing, Lifecycle & Notifications

  ### Tender Editing Rules
  * While a tender is `OPEN` and `now() < tender.deadline`, the owning `COMPANY` may update **only**:
    * `description` (text update);
    * `deadline` — **strictly forward** (`newDeadline > currentDeadline`). Shortening the deadline is prohibited.
  * **Immutable Fields:** `Tender.budget` cannot be modified after creation. Once a tender leaves `OPEN` (`AWARDED`, `EXPIRED`, `CANCELLED`), no fields can be edited.

  ### Tender Statuses (`TenderStatus`)
  1. **`OPEN`:** Default state upon creation. Accepts new bids while `now() < tender.deadline` and `hiddenAt == null`.
  2. **`AWARDED`:** Terminal state. Triggered manually when the `COMPANY` accepts a bid before the deadline, or automatically at `deadline` if at least one active (`PENDING`, non-hidden) bid exists. Sets `Tender.winningBidId`.
  3. **`EXPIRED`:** Terminal state. Triggered at `now() >= tender.deadline` **only** if zero active (`PENDING`, non-hidden) bids remain on the tender.
  4. **`CANCELLED`:** Terminal state. Triggered manually by the `COMPANY` owner while the tender is `OPEN`, or automatically when the company's account is soft-deleted.

  ### Bid Statuses (`BidStatus`)
  1. **`PENDING`:** Default state upon creation. Participates in `currentMin` (indexed via `[tenderId, status, amount]`).
  2. **`ACCEPTED`:** Assigned to the single winning bid (`Tender.winningBidId`) when the tender transitions to `AWARDED`.
  3. **`REJECTED`:** Assigned when the `COMPANY` manually rejects a `PENDING` bid, when another bid wins (`ACCEPTED`), or when the tender transitions to `CANCELLED` or `EXPIRED`. **All** remaining `PENDING` bids (including hidden bids with `hiddenAt != null`) transition to `REJECTED` so no dangling `PENDING` bids remain in a closed tender.
  4. **`CANCELED`:** System-assigned status when a bidder's account is soft-deleted (`User.deletedAt != null`) while their bid is `PENDING`.

  ### Automated Notifications (`Notification` & `NotificationType`)
  All notifications are created with `read = false`:
  * **`NEW_BID`:** Sent to the `COMPANY` owner whenever a valid new bid is placed on their tender.
  * **`BEATEN`:** Sent to the previous lowest bidder when a new valid lower bid (or a restored lower bid) outbids them.
  * **`APPROVED`:** Sent to the winning bidder when their bid becomes `ACCEPTED` (manually or via deadline auto-award).
  * **`AWARDED`:** Sent to the `COMPANY` owner when their tender closes automatically at `deadline` with an auto-selected winner (`Tender.winningBidId`).
  * **`REJECTED`:** Sent to a bidder when the company manually rejects their bid, another bid wins, or the tender is `CANCELLED`.
  * **`EXPIRED`:** Sent to the `COMPANY` owner when `deadline` passes with zero active bids (`TenderStatus.EXPIRED`).

  ---

  ## 4. Lazy Deadline Closing Mechanism (No Background Workers)

  * **Architecture:** The platform does **not** use background cron jobs or queue workers. Expired tenders are closed **lazily** on demand.
  * **Trigger Points:** Any read or write operation targeting a tender (fetching tender details/lists, placing a bid, accepting/rejecting a bid, editing, or unhiding) first checks if `tender.status === 'OPEN' && now() >= tender.deadline`.
  * **Atomic & Idempotent Execution:**
    * Closing runs inside a database transaction (`prisma.$transaction`) starting with an atomic conditional update: `UPDATE "Tender" SET status = ... WHERE id = :id AND status = 'OPEN'`.
    * **Why:** Checking `WHERE status = 'OPEN'` inside the transaction guarantees **idempotency** and prevents race conditions. If two concurrent requests hit an overdue tender simultaneously, only one transaction updates the row (`count === 1`) and dispatches notifications, while the second sees `count === 0` and skips duplicate side effects.
  * **Outcome:**
    * If at least one active (`PENDING`, `hiddenAt == null`) bid exists: the lowest `amount` bid (tie-breaker: earliest `createdAt` / lowest `id`) becomes `ACCEPTED`, `winningBidId` is set, **all** other `PENDING` bids (including hidden `hiddenAt != null` bids) become `REJECTED`, and `APPROVED`, `REJECTED`, and `AWARDED` notifications are created.
    * If no active (`PENDING`, `hiddenAt == null`) bids exist: the tender transitions to `EXPIRED`, any remaining hidden `PENDING` bids transition to `REJECTED`, and an `EXPIRED` notification is sent to the `COMPANY`.

  ---

  ## 5. Moderation & Edge Cases (`hiddenAt` / `hiddenById`)

  * **Soft-Hiding Content:** Moderators and Admins hide violating tenders or bids without deleting rows by setting `hiddenAt = now()` and `hiddenById = actor.id`. Hidden records (`hiddenAt != null`) are visible only to `MODERATOR` and `ADMIN`.
  * **Restoring a Hidden Bid (`hiddenAt = null`):**
    * **Open Tender Requirement:** A hidden bid can **only** be restored while its parent tender is `OPEN` and `now() < tender.deadline`. Restoring a bid on an `AWARDED`, `EXPIRED`, or `CANCELLED` tender is rejected with `409 Conflict` so `PENDING` bids never appear inside closed tenders.
    * **Higher than `currentMin`:** If a lower bid was placed while the hidden bid was concealed, restoring the old bid does **not** violate the 95% rule (each bid was valid when submitted). The restored bid returns to `PENDING` as an already-outbid entry (`amount > currentMin`), does not become the leader, and triggers no notifications.
    * **Lower than `currentMin`:** If the restored bid has a lower `amount` than the current active leader, it reclaims leadership (`currentMin` updates to its amount), subsequent bids must step down from it by 5%, and the displaced leader receives a `BEATEN` notification.
  * **Deadline Expiration While Tender is Hidden:**
    * Hiding a tender (`hiddenAt != null`) suspends public visibility and new bids, **not** the tender's deadline clock. If `now() >= tender.deadline` passes while the tender is hidden, lazy closing executes normally on the next access (e.g., when viewed by a moderator/admin or unhidden), transitioning the tender to `AWARDED` (if non-hidden `PENDING` bids exist) or `EXPIRED`.

  ---

  ---

## 6. Account Soft-Deletion & Referential Integrity (`onDelete: Restrict`)

* **No Physical Deletion & Auth Block:** Hard-deleting users, tenders, or bids via API endpoints is prohibited for all roles. Any user with `deletedAt != null` is immediately blocked from logging in or using existing session tokens (`401 Unauthorized`).
* **Email Anonymization on Soft-Delete:** Because `User.email` enforces a `@unique` constraint in PostgreSQL, soft-deleting an account (`deletedAt = now()`) **must** overwrite `User.email` in the same transaction with a unique placeholder (`deleted_${user.id}_${Date.now()}@deleted.local`), freeing the original email address for future registrations.
* **Last Admin Protection:** Before soft-deleting an `ADMIN` account, the server checks the active admin count (`role = 'ADMIN' AND deletedAt IS NULL`). If `count <= 1`, the request is rejected with `409 Conflict` so the system is never left without an administrator.
* **Cascading Deactivation & Database Foreign Keys (`onDelete: Restrict`):** Upon account soft-deletion, a single database transaction transitions all `OPEN` tenders owned by that user to `CANCELLED` (notifying active bidders with `REJECTED`) and transitions all `PENDING` bids placed by that user to `CANCELED` (recalculating `currentMin` on affected tenders). At the database schema level, all foreign keys on `Tender` (`company`, `winningBid`, `hiddenBy`) and `Bid` (`bidder`, `tender`, `hidden`) enforce `onDelete: Restrict` so historical financial and moderation records can never be orphaned or physically wiped.

