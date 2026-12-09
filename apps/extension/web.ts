/** The site an address is of, with and without www (one often leads to the other); null: not one of the web's */
export function originsOf(url: string): string[] | null {
  try {
    const { protocol, hostname } = new URL(url), bare = hostname.replace(/^www\./, '')
    if (!/^https?:$/.test(protocol)) return null
    // (only as it is: an https address asks for nothing of http)
    return /^[\d.]+$|^\[|^[^.]+$/.test(hostname) ? [`${protocol}//${hostname}/*`] : [`${protocol}//${bare}/*`, `${protocol}//www.${bare}/*`]
  } catch { return null }
}
