export const winterArt = import.meta.env.BASE_URL + 'brand/winter-mascots.webp'

/** The robot occupies the bottom-right 176px square of the 720×313 illustration. */
export default function PolarisMascot({ size = 36 }: { size?: number }) {
  return (
    <span
      className="polaris-mascot"
      aria-hidden="true"
      style={{ width: size, backgroundImage: 'url(' + winterArt + ')' }}
    />
  )
}
