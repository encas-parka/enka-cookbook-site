---
title: Generate File URLs Correctly
impact: MEDIUM
impactDescription: Proper URLs with thumbnails and access control
tags: files, urls, thumbnails, serving
---

## Generate File URLs Correctly

Use the SDK's `getURL` method to generate proper file URLs with thumbnail support and access tokens for protected files.

**Incorrect (manually constructing URLs):**

```javascript
// Hardcoded URL construction - brittle
const imageUrl = `http://localhost:8090/api/files/${record.collectionId}/${record.id}/${record.image}`;

// Missing token for protected files
const privateUrl = pb.files.getURL(record, record.document);
// Returns URL but file access denied if protected!

// Wrong thumbnail syntax
const thumb = `${imageUrl}?thumb=100x100`; // Wrong format
```

**Correct (using SDK methods):**

```javascript
// Basic file URL
const imageUrl = pb.files.getURL(record, record.image);
// Returns: http://host/api/files/COLLECTION/RECORD_ID/filename.jpg

// With thumbnail (for images only; thumb sizes must be configured on the field)
const thumbUrl = pb.files.getURL(record, record.image, {
  thumb: "100x100", // crop to a 100x100 viewbox (from center)
});

// Thumbnail options (Thumbs field option formats)
const thumbs = {
  cropCenter: pb.files.getURL(record, record.image, { thumb: "100x100" }), // crop from center
  cropTop: pb.files.getURL(record, record.image, { thumb: "100x100t" }), // crop from top
  cropBottom: pb.files.getURL(record, record.image, { thumb: "100x100b" }), // crop from bottom
  fitInside: pb.files.getURL(record, record.image, { thumb: "100x100f" }), // fit inside, no crop
  width: pb.files.getURL(record, record.image, { thumb: "100x0" }), // resize to width (aspect preserved)
  height: pb.files.getURL(record, record.image, { thumb: "0x100" }), // resize to height (aspect preserved)
};

// Force browsers to download instead of previewing
const downloadUrl = pb.files.getURL(record, record.document, { download: 1 });

// Protected files (require auth)
async function getProtectedFileUrl(record, filename) {
  // Get file access token (valid for limited time)
  const token = await pb.files.getToken();

  // Include token in URL
  return pb.files.getURL(record, filename, { token });
}

// Example with protected document
async function downloadDocument(record) {
  const token = await pb.files.getToken();
  const url = pb.files.getURL(record, record.document, { token });

  // Token is appended: ...?token=xxx
  window.open(url, "_blank");
}
```

**React component example:**

```jsx
function UserAvatar({ user, size = 50 }) {
  if (!user.avatar) {
    return <DefaultAvatar size={size} />;
  }

  const avatarUrl = pb.files.getURL(user, user.avatar, {
    thumb: `${size}x${size}`,
  });

  return (
    <img
      src={avatarUrl}
      alt={user.name}
      width={size}
      height={size}
      loading="lazy"
    />
  );
}

function ImageGallery({ record }) {
  // Record has multiple images
  const images = record.images || [];

  return (
    <div className="gallery">
      {images.map((filename, index) => (
        <img
          key={filename}
          src={pb.files.getURL(record, filename, { thumb: "200x200" })}
          onClick={() => openFullSize(record, filename)}
          loading="lazy"
        />
      ))}
    </div>
  );
}

function openFullSize(record, filename) {
  const fullUrl = pb.files.getURL(record, filename);
  window.open(fullUrl, "_blank");
}
```

**Handling file URLs in lists:**

```javascript
// Efficiently generate URLs for list of records
const posts = await pb.collection("posts").getList(1, 20, {
  expand: "author",
});

const postsWithUrls = posts.items.map((post) => ({
  ...post,
  thumbnailUrl: post.image
    ? pb.files.getURL(post, post.image, { thumb: "300x200" })
    : null,
  authorAvatarUrl: post.expand?.author?.avatar
    ? pb.files.getURL(post.expand.author, post.expand.author.avatar, {
        thumb: "40x40",
      })
    : null,
}));
```

**Thumbnail format reference:**

| Format | Description                                                  |
| ------ | ------------------------------------------------------------ |
| `WxH`  | Crop to WxH viewbox (from center)                            |
| `WxHt` | Crop to WxH viewbox (from top)                               |
| `WxHb` | Crop to WxH viewbox (from bottom)                            |
| `WxHf` | Fit inside WxH viewbox (without cropping; aspect preserved)  |
| `Wx0`  | Resize to W width preserving aspect ratio                    |
| `0xH`  | Resize to H height preserving aspect ratio                   |

Thumbnails currently support `jpg`, `png`, `gif` (first frame) and partially `webp` (stored as `png`). The original file is returned if the requested thumb is not found or is not an image. Protected files require `pb.files.getToken()` (default token validity 3 min).

Reference: [PocketBase Files — File URL](https://pocketbase.io/docs/files-handling/#file-url) · [Protected files](https://pocketbase.io/docs/files-handling/#protected-files)

**Performance and caching:**

```javascript
// File URLs are effectively immutable (randomized filenames on upload).
// This makes them ideal for aggressive caching.

// Configure Cache-Control via reverse proxy (Nginx/Caddy):
// location /api/files/ { add_header Cache-Control "public, immutable, max-age=86400"; }

// Thumbnails are generated on first request and cached by PocketBase.
// Pre-generate expected thumb sizes after upload to avoid cold-start latency:
async function uploadWithThumbs(record, file) {
  const updated = await pb
    .collection("posts")
    .update(record.id, { image: file });

  // Pre-warm thumbnail cache by requesting expected sizes
  const sizes = ["100x100", "300x200", "800x600"];
  await Promise.all(
    sizes.map((size) =>
      fetch(pb.files.getURL(updated, updated.image, { thumb: size })),
    ),
  );

  return updated;
}
```

**S3 file serving optimization:**

When using S3 storage, PocketBase proxies all file requests through the server. For better performance with public files, serve directly from your S3 CDN:

```javascript
// Default: All file requests proxy through PocketBase
const url = pb.files.getURL(record, record.image);
// -> https://myapp.com/api/files/COLLECTION/ID/filename.jpg (proxied)

// For public files with a public S3 bucket/CDN (outside the default proxy),
// the stored key is collectionId/recordId/filename:
const cdnBase = "https://cdn.myapp.com"; // your public bucket/CDN domain
const cdnUrl = `${cdnBase}/${record.collectionId}/${record.id}/${record.image}`;
// Bypasses PocketBase, served directly from the CDN edge.
// NOTE: this is an app-specific optimization only for public files/buckets
// (not documented PocketBase behavior); protected files must go through
// PocketBase for token/ViewRule validation.
```

> **Note (JS SDK v0.26.7):** `pb.files.getURL()` serializes query parameters the same way as the fetch methods — passing `null` or `undefined` as a query param value is silently skipped from the generated URL.
