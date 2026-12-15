// Tidies the author text Wikimedia Commons returns, for photo credit lines:
// "Unknown authorUnknown author" → "Unknown author", "Julian Herzog (Website)"
// → "Julian Herzog", "Kilnburn (talk) 21:54, 30 March 2009 (UTC)" → "Kilnburn",
// "User:Darwinek" → "Darwinek". Long free-text notices are left for a person
// to shorten by hand in the photos JSON (the fetch scripts never overwrite an
// existing entry).
export function cleanAuthor(a = '') {
  let s = a.replace(/\s+/g, ' ').trim()
  s = s.replace(/^(.+?)\1$/, '$1')
  s = s.replace(/\s*\((talk|Diskussion|Website|contact me)\)[^]*$/i, '')
  s = s.replace(/^(Photo|Photograph by|Photographer):\s*/i, '')
  s = s.replace(/\(?\buser:\s*/gi, '').replace(/^User /, '')
  s = s.replace(/^No machine-readable author provided\. (.+?)(~commonswiki)? assumed.*$/, '$1')
  return s.trim() || 'Unknown author'
}
