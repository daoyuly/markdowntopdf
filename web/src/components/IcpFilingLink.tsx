export const ICP_FILING_NUMBER = '京ICP备16032693号-8'
export const ICP_FILING_URL = 'https://beian.miit.gov.cn/'

const IcpFilingLink = () => {
  return (
    <a
      href={ICP_FILING_URL}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-block text-xs text-gray-500 transition-colors hover:text-gray-700 hover:underline"
    >
      {ICP_FILING_NUMBER}
    </a>
  )
}

export default IcpFilingLink
