import {setupRecords} from './record-ui.mjs';
import { selection } from '../campaigns/context.mjs';
import { renderPrep } from './view.mjs';

export function setupWorkshop({ view, stock, getState, getCampaign, getProfile, entry, change, render, artwork, isBusy, chronicle }) {
  let section = 'overview';
  let selectedItem;

  view.addEventListener('click', event => {
    const button = event.target.closest('[data-section], [data-material]');
    if (!button || isBusy()) return;
    if (button.dataset.section) {
      section = button.dataset.section;
      selectedItem = undefined;
      render(`[data-section="${section}"]`);
    } else {
      selectedItem = Number(button.dataset.material);
      render(`[data-material="${selectedItem}"]`);
    }
  });

  return {
    mount:setupRecords({view,stock,getProfile,getCampaign,entry,change,render}),
    page: (campaign, profile) => renderPrep(campaign, profile, selection(getState()).setting, artwork, section, selectedItem, chronicle),
    reset() {
      section = 'overview';
      selectedItem = undefined;
    }
  };
}
