/** @type {import('syncpack').RcFile} */
export default {
  indent: '  ',
  sortFirst: ['name'],
  versionGroups: [
    {
      label: 'ignore generated HTTP SDK (TypeSpec emitter)',
      isIgnored: true,
      packages: ['@call-calendar/api-client'],
    },
  ],
}