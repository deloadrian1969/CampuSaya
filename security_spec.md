# CampuSaya Security Specification & Rules Audit

## 1. Data Invariants
1. **Master Deny-All Rule**: All unmapped collections or paths are closed by default (`match /{document=**} { allow read, write: if false; }`).
2. **Path Sanitization**: All document IDs must adhere to `isValidId(id)` (`^[a-zA-Z0-9_\-]+$` and length `<= 128`).
3. **Incident Creation**:
   - Anyone (or authenticated student) can create an incident report to ensure accessible reporting.
   - Incoming payload must satisfy `isValidIncident(incoming())`.
   - Keys must be strictly validated without extra unknown fields.
   - Status must initialize to 'submitted'.
4. **Incident Updates**:
   - Only authorized staff/admins (`isAdmin()`) can modify status, assigned officer, or triage notes.
   - Immutability of tracking code and createdAt.
5. **Incident Messages**:
   - Subcollection `/incidents/{incidentId}/messages/{messageId}`.
   - Creation requires parent incident exists (`exists(/databases/$(database)/documents/incidents/$(incidentId))`).
   - Senders can be student or counselor.
6. **Admins Collection**:
   - `/admins/{adminId}` read and write strictly reserved for verified admins.
   - User email from runtime: `deloadrian1969@gmail.com`.
7. **Connection Test**:
   - `/test/{testId}` allows get for validating client connection.

## 2. Dirty Dozen Malicious Payloads
1. **Shadow Field Injection**: Attempt to create an incident with `{ isPrivileged: true, backdoor: "active" }`.
2. **Status Escalation on Creation**: Attempt to create an incident with `status: "resolved"`.
3. **Tracking Code Poisoning**: Attempt to set a 50KB tracking code to cause memory exhaustion.
4. **Id Traversal / Junk Characters**: Attempt to write to `/incidents/..%2Fadmin`.
5. **Orphan Message**: Attempt to create a message in a non-existent incident `/incidents/fake-id-999/messages/msg1`.
6. **Non-Admin Admin Self-Assignment**: An unauthenticated user writing to `/admins/{uid}` to give themselves `super_admin`.
7. **Admins List Query Scraping**: Attempt to list all administrator credentials anonymously.
8. **Negative Length or Invalid Type in message**: Passing a number or boolean in place of message string.
9. **Tampering with Tracking Code**: Update request changing `trackingCode`.
10. **Tampering with CreatedAt Timestamp**: Update request rewriting `createdAt`.
11. **Excessive String Payload Attack**: Submitting 10MB description in incident.
12. **Blanket Query Scraping**: Attempting `collection(db, 'incidents')` list without proper access.

## 3. Test Runner
Included in `firestore.rules.test.ts` to verify security isolation.
