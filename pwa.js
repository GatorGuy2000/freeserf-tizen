// SPDX-License-Identifier: GPL-3.0-or-later

const standaloneDisplay = matchMedia('(display-mode: standalone)');
const installHelp = document.getElementById('installHelp');

function updateDisplayMode() {
    const installed = standaloneDisplay.matches || navigator.standalone === true;
    document.body.classList.toggle('standalone', installed);
    installHelp.hidden = installed || location.protocol !== 'https:';
}

standaloneDisplay.addEventListener('change', updateDisplayMode);
window.addEventListener('pageshow', updateDisplayMode);
updateDisplayMode();
