// The name in a photo credit line: Commons sometimes gives it twice in a row
// ("Unknown authorUnknown author") and sometimes in lower case ("anonymous").
// Every credit starts with a capital letter.
export function creditName(author = '') {
  const s = author.replace(/^(.+?)\1$/, '$1').trim()
  return s.charAt(0).toLocaleUpperCase() + s.slice(1)
}
