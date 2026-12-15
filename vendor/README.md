# Vendored libraries

Files the published site loads at run time, kept here so the course needs no outside
server (no CDN) to work in a classroom.

## pglite/

[PGlite](https://pglite.dev) 0.6.3: PostgreSQL compiled to WebAssembly, which runs the
SQL in every lecture inside the student's browser. Apache 2.0 / PostgreSQL licenses.

To update it, change the version in `package.json`, run `npm install`, and copy the files
the browser loads (`index.js`, the `chunk-*.js` files it imports, `pglite.wasm`,
`pglite.data`, `initdb.wasm`) from `node_modules/@electric-sql/pglite/dist/` over the
ones here. Then run `node --test tests/*.test.js` and render the site.
