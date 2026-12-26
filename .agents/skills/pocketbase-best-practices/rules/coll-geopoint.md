---
title: Use GeoPoint Fields for Location Data
impact: MEDIUM
impactDescription: Store coordinates in the native geoPoint field and filter with geoDistance()
tags: collections, geopoint, location, geographic, maps
---

## Use GeoPoint Fields for Location Data

PocketBase provides a dedicated `geoPoint` field type for storing `{lon, lat}` coordinates with built-in distance filtering via `geoDistance(lonA, latA, lonB, latB)`.

**Incorrect (storing coordinates as separate fields or a json blob):**

```javascript
// Separate lat/lon fields - no built-in distance filter
const placesSchema = [
  { name: "name", type: "text" },
  { name: "latitude", type: "number" },
  { name: "longitude", type: "number" },
];

// Manual distance calculation - complex and slow
async function findNearby(lat, lon, maxKm) {
  const places = await pb.collection("places").getFullList();

  // Calculate distance for every record client-side
  return places.filter((place) => {
    const dist = haversine(lat, lon, place.latitude, place.longitude);
    return dist <= maxKm;
  });
}
```

**Correct (using the geoPoint field):**

```javascript
// geoPoint stores a serialized JSON object: { "lon": ..., "lat": ... }
// (the zero value is the "Null Island" { lon: 0, lat: 0 })
const placesSchema = [
  { name: "name", type: "text" },
  { name: "location", type: "geoPoint" },
];

// Creating a record with a geoPoint value
await pb.collection("places").create({
  name: "Coffee Shop",
  location: { lon: -73.9857, lat: 40.7484 }, // Note: lon first in the object keys
});

// Filter nearby locations using geoDistance(lonA, latA, lonB, latB)
// Returns the Haversine distance in kilometers.
async function findNearby(lon, lat, maxKm) {
  const places = await pb.collection("places").getList(1, 50, {
    filter: pb.filter("geoDistance(location.lon, location.lat, {:lon}, {:lat}) <= {:maxKm}", {
      lon,
      lat,
      maxKm,
    }),
  });

  return places;
}

// Find places within 5km of Times Square
const nearbyPlaces = await findNearby(-73.9857, 40.758, 5);

// The same function is available in API rules, e.g. office listRule:
// geoDistance(location.lon, location.lat, 23.32, 42.69) < 25
```

**geoDistance() function:**

```javascript
// Signature: geoDistance(lonA, latA, lonB, latB)
// Arguments may be plain numbers or collection field identifiers; non-numeric
// identifiers resolve to null. Always results in a single value (any/at-least-one-of
// semantics even when arguments originate from a multiple relation field).

// In filter expressions
filter: 'geoDistance(location.lon, location.lat, -73.9857, 40.7484) <= 5';

// With parameter binding (recommended)
filter: pb.filter(
  "geoDistance(location.lon, location.lat, {:lon}, {:lat}) <= {:radius}",
  { lon: -73.9857, lat: 40.7484, radius: 5 },
);
```

**Sorting caveat:** `sort` accepts only collection field names (plus `@random`/`@rowid`), not filter expressions. `geoDistance(...)` cannot be used in `sort`; fetch the filtered matches and sort client-side (or restrict the result with a radius filter first).

**Use cases:**

- Store-locator / find nearby
- Delivery radius validation
- Geofencing in API rules
- Location-based search results

**Limitations:**

- Haversine (spherical Earth) distance in kilometers
- No polygon/area containment queries
- Single point per field (use multiple fields for routes)

Reference: [PocketBase GeoPoint field](https://pocketbase.io/docs/collections/#geopoint) · [geoDistance() in filters](https://pocketbase.io/docs/api-rules-and-filters/#geodistancelona-lata-lonb-latb)
