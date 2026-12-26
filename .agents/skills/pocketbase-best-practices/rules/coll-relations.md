---
title: Configure Relations with Proper Cascade Options
impact: CRITICAL
impactDescription: Maintains referential integrity, prevents orphaned records, controls deletion behavior
tags: collections, relations, foreign-keys, cascade, design
---

## Configure Relations with Proper Cascade Options

Relation fields connect collections together. Proper cascade configuration ensures data integrity when referenced records are deleted.

**Incorrect (default cascade behavior not considered):**

```javascript
// Relation without considering deletion behavior
// (collectionId must be the target collection's actual ID)
const ordersFields = [
  {
    name: "customer",
    type: "relation",
    collectionId: "<customers_collection_id>",
    maxSelect: 1,
    required: true,
    // cascadeDelete defaults to false
  },
  {
    name: "products",
    type: "relation",
    collectionId: "<products_collection_id>",
    maxSelect: 99,
  },
];

// Deleting a referenced customer with a required relation fails:
// "Failed to delete record. Make sure that the record is not part of a required relation reference."
await pb.collection("customers").delete(customerId);
```

**Correct (explicit cascade configuration):**

```javascript
// Carefully configured relations (flat field options)
const ordersFields = [
  {
    name: "customer",
    type: "relation",
    collectionId: "<customers_collection_id>",
    maxSelect: 1,
    required: true,
    cascadeDelete: false, // keep orders when a customer is deleted (deletion will be blocked)
  },
  {
    name: "products",
    type: "relation",
    collectionId: "<products_collection_id>",
    maxSelect: 99,
    cascadeDelete: false,
  },
];

// For dependent data like comments - cascade delete makes sense
const commentsFields = [
  {
    name: "post",
    type: "relation",
    collectionId: "<posts_collection_id>",
    maxSelect: 1,
    cascadeDelete: true, // delete this comment when its post is deleted
  },
];
// NOTE: For audit logs, avoid cascadeDelete - logs should be retained
// for compliance/forensics even after the referenced user is deleted.
// Use cascadeDelete: false and handle user deletion separately.

// Handle deletion manually when cascade is false
try {
  await pb.collection("customers").delete(customerId);
} catch (e) {
  if (e.status === 400) {
    // Customer has required orders - handle appropriately
    // Option 1: Soft delete (set 'deleted' flag)
    // Option 2: Reassign orders
    // Option 3: Delete orders first
  }
}
```

**Cascade semantics (what actually happens on delete):**

- The reference ID is removed from the referencing record's relation value.
- `cascadeDelete: true` — delete the referencing record too, **only if no other active references remain in that field** (for multiple relations).
- `cascadeDelete: false` (default) — the reference is unset; if the field is `required` and this was the last reference, the delete fails with an error.
- Set `required: true` or `minSelect` when a record must always keep a relation; both are enforced on save/delete.

**Best practices:**

- Use `cascadeDelete: true` for dependent data (comments on posts)
- Use `cascadeDelete: false` for important data (orders, transactions, audit logs)
- Consider soft deletes for audit trails
- Document your cascade strategy

Reference: [PocketBase Collections — RelationField](https://pocketbase.io/docs/collections/#relationfield) · [API Collections — relation field options](https://pocketbase.io/docs/api-collections/)