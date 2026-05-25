import { refreshWithUpdates } from '../services/brandingPrices.js';
refreshWithUpdates().then(()=>{
  console.log('Branding prices refreshed');
  process.exit(0);
}).catch(e=>{
  console.error(e);
  process.exit(1);
});
