/**
 * JSON for the inside of a `<script type="application/ld+json">`.
 *
 * `JSON.stringify` is not enough there: the HTML parser ends the element at the
 * first `</script`, wherever it is, including inside a JSON string. The escapes
 * below are ordinary JSON, so a reader gets back exactly the same data.
 */
export function serializeJsonLd(value: unknown): string {
    return (JSON.stringify(value) ?? 'null')
        .replace(/</g, '\\u003c')
        .replace(/>/g, '\\u003e')
        .replace(/&/g, '\\u0026')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');
}
