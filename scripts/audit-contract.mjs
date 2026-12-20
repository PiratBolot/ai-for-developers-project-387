export const auditIds = ['document-title', 'html-has-lang', 'meta-description', 'image-alt', 'button-name', 'link-name', 'color-contrast'];

export function isHomepageUrl(url) {
  return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password &&
    url.pathname === '/' && !url.search && !url.hash;
}
