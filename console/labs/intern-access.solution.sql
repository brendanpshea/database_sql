-- One way to finish the lab. Used by tests/labs.test.js; not published with the site.
REVOKE ALL ON artists, albums, products, customers, sales, sale_items FROM alex;
CREATE ROLE interns NOLOGIN;
GRANT SELECT ON artists, albums, products TO interns;
GRANT interns TO alex;
DROP OWNED BY sam;
DROP ROLE sam;
