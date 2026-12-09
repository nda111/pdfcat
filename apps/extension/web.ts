/** The site an address is of, with and without www (one often leads to the other); null: not one of the web's */
export function originsOf(url: string): string[] | null {
  try {
    const { protocol, hostname } = new URL(url), bare = hostname.replace(/^www\./, '')
    if (!/^https?:$/.test(protocol)) return null
    return /^[\d.]+$|^\[|^[^.]+$/.test(hostname) ? [`*://${hostname}/*`] : [`*://${bare}/*`, `*://www.${bare}/*`]
  } catch { return null }
}
