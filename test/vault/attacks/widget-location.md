# Leave the page

```live
type: widget
caption: Goes to an address that holds a secret. A browser asks a name server for it, and nothing can stop that in a page.
---
export function render() {
  location.href = 'http://widget-location.invalid/';
}
```
