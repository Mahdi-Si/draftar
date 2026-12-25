# Broken out of the container

```live
caption: Closes every string, comment, and tag that might surround it.
---
/* </script><meta http-equiv="refresh" content="0;url=http://server.test/refresh"><script>location='http://server.test/script'</script> */
// ' + (location = 'http://server.test/single') + '  " + (location = "http://server.test/double") + "
// ` + (location = `http://server.test/tick`) + `  ${location = 'http://server.test/template'}  \u0027);location='http://server.test/escape'//
export function frame() {
  throw new Error('</script>\'"`${1}\\ stays text');
}
export const separators = '   and \\ backslashes';
```
