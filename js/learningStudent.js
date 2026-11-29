/* Shared cards for the static mentorship hub, home and progress pages. */
(function (window) {
  'use strict';
  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function link(label, href, className) {
    const node = element('a', className || 'learn-link', label);
    node.href = href;
    return node;
  }
  function moduleUrl(slug, stage) {
    const query = new URLSearchParams({area: slug});
    if (stage && window.MENTORSHIP_STAGES.some(s => s.id === stage)) query.set('stage', stage);
    return 'module.html?' + query;
  }
  function renderAreas(container, view) {
    const session = window.BigMindsSession.get();
    const fragment = document.createDocumentFragment();
    for (const mod of window.MENTORSHIP_MODULES) {
      const state = session.moduleProgress?.[mod.slug] || {};
      const done = window.MENTORSHIP_STAGES.filter(stage => state.completedStages?.includes(stage.id)).length;
      const card = element('article', 'learn-area');
      const header = element('div', 'learn-area-heading');
      const icon = element('span', 'learn-area-icon ' + mod.theme.badgeBg, mod.icon);
      icon.setAttribute('aria-hidden', 'true');
      header.append(icon, element(view === 'hub' ? 'h2' : 'h3', '', mod.title));
      card.append(header);
      if (session.activeInterests?.includes(mod.interestTag)) card.append(element('p', 'learn-match', 'Matches your Curiosity Quiz'));
      if (view !== 'progress') card.append(element('p', '', mod.summary));
      if (view === 'hub' && mod.outcomes?.length) {
        const objectives = element('ul', 'learn-objectives');
        mod.outcomes.forEach(value => objectives.append(element('li', '', value)));
        card.append(element('h3', 'learn-label', 'What you’ll learn'), objectives);
      }
      const progress = element('p', 'learn-count', done + ' of 6 stages complete');
      const bar = element('progress');
      bar.max = 6;
      bar.value = done;
      bar.setAttribute('aria-label', mod.title + ' stage progress');
      const actions = element('div', 'learn-actions');
      actions.append(link(done || state.lastStage ? 'Continue learning' : 'Open module', moduleUrl(mod.slug, state.lastStage), 'learn-button'));
      if (view === 'hub') actions.append(link('Try a challenge', moduleUrl(mod.slug, 'practise')));
      card.append(progress, bar, actions);
      fragment.append(card);
    }
    if (!fragment.childNodes.length) fragment.append(element('p', 'learn-message', 'Mentorship areas are currently unavailable.'));
    container.replaceChildren(fragment);
  }
  window.LearningStudent = {renderAreas, moduleUrl, link};
})(window);
