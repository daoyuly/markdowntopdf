import SiteFooterLinks from './SiteFooterLinks'

/** One compact footer shared by the editor and every content/auth page. */
const SiteFooter = () => (
  <footer className="w-full flex-shrink-0 border-t border-gray-200 bg-white px-3 py-1.5 text-center">
    <SiteFooterLinks />
  </footer>
)

export default SiteFooter
