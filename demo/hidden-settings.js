// Settings sections that need a server, or a key nobody should type into a demo.
export const HIDDEN_SETTINGS = new Set([
  'ai', 'foodsources', 'apitokens', 'notifications', 'backup', 'import', 'kitchens', 'updates', 'users', 'auth', 'webhooks', 'email',
]);

export const HIDDEN_SETTINGS_NOTE = {
  text: "This demo leaves out settings that need a server, like users, kitchens, backups and the Trace assistant. They're all in the full app.",
  link: 'See all settings',
  url: 'https://traceapps.github.io/docs/cooktrace/settings/',
};
