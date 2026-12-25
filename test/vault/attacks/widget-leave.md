# Take the frame to a server

```live
type: widget
caption: Goes to a server, which could then answer with a page of its own.
---
export function render() {
  location.href = 'http://server.test/leave';
}
```
