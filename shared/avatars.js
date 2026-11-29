// Hacker avatars. Rendering (identicon) is done in frontend/js/components/avatar.js.
export const AVATARS = [
  { id: 'ghost', name: 'Ghost', color: '#00ff9c', price: 0 },
  { id: 'cipher', name: 'Cipher', color: '#00e5ff', price: 0 },
  { id: 'viper', name: 'Viper', color: '#7dff3d', price: 0 },
  { id: 'nova', name: 'Nova', color: '#3d8bff', price: 0 },
  { id: 'byte', name: 'Byte', color: '#ffd23d', price: 0 },
  { id: 'zero', name: 'Zero', color: '#ff3d6e', price: 0 },
  { id: 'raven', name: 'Raven', color: '#b45cff', price: 0 },
  { id: 'neon', name: 'Neon', color: '#ff6bd6', price: 0 },
  { id: 'phantom', name: 'Phantom', color: '#e0e0ff', price: 400 },
  { id: 'oracle', name: 'Oracle', color: '#ffae00', price: 600 },
  { id: 'kraken', name: 'Kraken', color: '#00ffd5', price: 800 },
  { id: 'singularity', name: 'Singularity', color: '#ff0040', price: 1200 },
];

export const avatarById = (id) => AVATARS.find((a) => a.id === id) || AVATARS[0];
