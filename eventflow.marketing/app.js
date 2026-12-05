'use strict';

const routeMotion = window.matchMedia('(prefers-reduced-motion: no-preference)');

function playRoute(diagram) {
  if (!routeMotion.matches) return;
  if (diagram.classList.contains('is-routing')) {
    diagram.classList.remove('is-routing');
    // Resolve the reset so a new selection restarts a route already in flight.
    void diagram.offsetWidth;
  }
  diagram.classList.add('is-routing');
}

if ('IntersectionObserver' in window) {
  const routeObserver = new IntersectionObserver((entries, observer) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      if (!entry.target.classList.contains('is-routing')) playRoute(entry.target);
      observer.unobserve(entry.target);
    }
  }, { threshold: 0.6 });
  routeObserver.observe(document.querySelector('.hero .route-diagram'));
} else {
  playRoute(document.querySelector('.hero .route-diagram'));
}

const deliveries = {
  fulfillment: {
    id: 'DLV-ORD-123-01', endpoint: 'Fulfillment', url: 'https://fulfillment.example.test/events',
    code: '200', result: 'OK', note: 'Attempt 1 · 184 ms', tone: 'good'
  },
  inventory: {
    id: 'DLV-ORD-123-02', endpoint: 'Inventory', url: 'https://inventory.example.test/events',
    code: '503', result: 'Service Unavailable', note: 'Attempt 5 · 440 ms', tone: 'bad'
  },
  notifications: {
    id: 'DLV-ORD-123-03', endpoint: 'Customer Notifications', url: 'https://notifications.example.test/events',
    code: '204', result: 'No Content', note: 'Attempt 1 · 132 ms', tone: 'good'
  }
};
const eventList = document.querySelector('.event-list');
const eventDetail = document.querySelector('#event-detail');
const tryReplayButton = document.querySelector('#try-replay');
const replayButton = document.querySelector('#replay');
const replayNotice = document.querySelector('#replay-notice');
const replaySource = document.querySelector('#replay-source');
const deliveryId = document.querySelector('#delivery-id');
const attemptEndpoint = document.querySelector('#attempt-endpoint');
const attemptUrl = document.querySelector('#attempt-url');
const attemptLabel = document.querySelector('#attempt-label');
const attemptResult = document.querySelector('#attempt-result');
const attemptNote = document.querySelector('#attempt-note');
const attemptHistory = document.querySelector('#attempt-history');

function inspectDelivery(name) {
  const delivery = deliveries[name];
  for (const row of eventList.querySelectorAll('.event')) {
    row.setAttribute('aria-pressed', String(row.dataset.delivery === name));
  }
  const isReplay = name === 'replay';
  const isInventory = name === 'inventory';
  deliveryId.textContent = delivery.id;
  attemptEndpoint.textContent = delivery.endpoint;
  attemptUrl.textContent = delivery.url;
  attemptLabel.textContent = isReplay ? 'New delivery' : 'Latest attempt';
  attemptResult.textContent = delivery.result;
  if (delivery.code) {
    const responseCode = document.createElement('code');
    responseCode.textContent = delivery.code;
    attemptResult.prepend(responseCode, ' ');
  }
  attemptResult.dataset.tone = delivery.tone;
  attemptNote.textContent = delivery.note;
  attemptHistory.hidden = !isInventory && !isReplay;
  attemptHistory.querySelector('caption').textContent = isReplay ? 'Original delivery · Last three attempts' : 'Last three attempts';
  replaySource.hidden = !isReplay;
  replayNotice.hidden = !isInventory && !isReplay;
  replayButton.hidden = !isInventory || Boolean(deliveries.replay);
}

eventList.addEventListener('click', event => {
  const row = event.target.closest('.event');
  if (row) inspectDelivery(row.dataset.delivery);
});

tryReplayButton.addEventListener('click', () => {
  inspectDelivery('inventory');
  eventDetail.scrollIntoView({ block: 'start' });
  attemptEndpoint.focus({ preventScroll: true });
});

replayButton.addEventListener('click', () => {
  if (deliveries.replay) return;
  const { id, endpoint, url } = deliveries.inventory;
  deliveries.replay = {
    id: 'DLV-ORD-123-04', endpoint, url,
    result: 'Queued', note: 'No attempts yet', tone: 'queued'
  };
  replaySource.querySelector('code').textContent = id;
  const original = eventList.querySelector('[data-delivery="inventory"]');
  const replayRow = original.cloneNode(true);
  replayRow.dataset.delivery = 'replay';
  if (routeMotion.matches) replayRow.classList.add('is-new-delivery');
  replayRow.querySelector('small').textContent = endpoint + ' · Replay';
  const badge = replayRow.querySelector('.status');
  badge.className = 'status queued';
  badge.querySelector('use').setAttribute('href', '#i-replay');
  badge.lastChild.textContent = 'Queued';
  original.after(replayRow);
  inspectDelivery('replay');
  replayNotice.textContent = 'Replay queued for Inventory. The original delivery and its attempts are still available.';
  attemptEndpoint.focus({ preventScroll: true });
});

const scenarios = JSON.parse(document.querySelector('#scenario-data').textContent);
const scenarioSelector = document.querySelector('.scenario-selector');
const scenarioDiagram = document.querySelector('#scenario-diagram');
const scenarioSource = scenarioDiagram.querySelector('.route-source strong');
const scenarioEvent = scenarioDiagram.querySelector('.route-source code');
const scenarioChoices = [...scenarioSelector.querySelectorAll('[data-scenario]')];
const scenarioReady = scenarioDiagram.querySelector('.scenario-ready');
const scenarioRetries = scenarioDiagram.querySelector('.scenario-retries dd');
const scenarioDead = scenarioDiagram.querySelector('.scenario-dead dd');
const scenarioSummary = document.querySelector('#scenario-summary');
const scenarioPlayback = document.querySelector('#scenario-skip');
const scenarioLanes = [...scenarioDiagram.querySelectorAll('.route-endpoints > li')].map(row => ({
  row,
  endpoint: row.querySelector('strong'),
  outcome: row.querySelector('.outcome'),
  state: row.querySelector('.scenario-state'),
  history: row.querySelector('.scenario-history')
}));
const maxScenarioAttempts = 3;
let scenarioIndex = 0;
let scenarioResponses;
let scenarioTimer;
let scenarioObserver;

function prepareScenario(index) {
  const scenario = scenarios[index];
  const recovered = Math.random() < 0.5 ? [503, 200] : [503, 503, 200];
  scenarioResponses = [[200], recovered, Array(maxScenarioAttempts).fill(503)];
  for (let last = scenarioResponses.length - 1; last > 0; last--) {
    const swap = Math.floor(Math.random() * (last + 1));
    [scenarioResponses[last], scenarioResponses[swap]] = [scenarioResponses[swap], scenarioResponses[last]];
  }

  scenarioIndex = index;
  scenarioChoices.forEach((button, position) => button.setAttribute('aria-pressed', String(position === index)));
  scenarioDiagram.setAttribute('aria-label', scenario.label + ' flow');
  scenarioSource.textContent = scenario.source;
  scenarioEvent.textContent = scenario.event;
  scenarioLanes.forEach((lane, position) => {
    lane.endpoint.textContent = scenario.endpoints[position][0];
    lane.history.replaceChildren();
  });
}

function appendScenarioAttempt(history, number, response) {
  const item = document.createElement('li');
  const code = document.createElement('code');
  item.dataset.response = response;
  code.textContent = number + ' · ' + response;
  item.append(code);
  history.append(item);
}

function renderScenarioPhase(attempt, sending) {
  const completed = sending ? attempt - 1 : attempt;
  let waiting = 0;
  let dead = 0;
  scenarioDiagram.dataset.phase = attempt === 0 ? 'queued' : sending ? 'sending' : 'response';

  scenarioLanes.forEach((lane, position) => {
    const responses = scenarioResponses[position];
    const shown = Math.min(completed, responses.length);
    for (let previous = lane.history.children.length; previous < shown; previous++) {
      appendScenarioAttempt(lane.history, previous + 1, responses[previous]);
    }

    let state = 'queued';
    let status = 'Queued';
    if (shown === responses.length) {
      if (responses[shown - 1] === 200) {
        state = 'delivered';
        status = 'Delivered on attempt ' + shown;
      } else {
        state = 'dead';
        status = 'Dead-lettered';
        dead++;
      }
    } else if (sending) {
      state = 'sending';
      status = 'Sending attempt ' + attempt;
    } else if (attempt > 0) {
      state = 'retrying';
      status = 'Retry scheduled';
      waiting++;
    }

    const outcome = scenarios[scenarioIndex].endpoints[position][1];
    lane.row.dataset.state = state;
    lane.state.textContent = status;
    lane.outcome.textContent = state === 'delivered' ? outcome : 'On delivery: ' + outcome;
  });

  scenarioReady.textContent = attempt === 0 ? '3 deliveries ready' : 'Delivery queue';
  scenarioRetries.textContent = waiting + ' waiting';
  scenarioRetries.parentElement.dataset.active = String(waiting > 0);
  scenarioDead.textContent = dead === 1 ? '1 delivery' : '0 deliveries';
  scenarioDead.parentElement.dataset.active = String(dead > 0);

  if (attempt === 0) {
    scenarioSummary.textContent = 'EventFlow queued one delivery per endpoint.';
  } else if (sending) {
    scenarioSummary.textContent = attempt === 1 ? 'Sending three independent deliveries.' : 'Sending attempt ' + attempt + ' to the endpoints still retrying.';
  } else if (attempt === maxScenarioAttempts) {
    scenarioSummary.textContent = 'Two delivered. One moved to the dead-letter queue.';
  } else {
    scenarioSummary.textContent = waiting === 1 ? 'One delivery is waiting to retry.' : waiting + ' deliveries are waiting to retry.';
  }
}

function finishScenario(completedNaturally = false) {
  window.clearTimeout(scenarioTimer);
  scenarioDiagram.dataset.playing = 'false';
  scenarioPlayback.textContent = 'Play again';
  renderScenarioPhase(maxScenarioAttempts, false);
  if (completedNaturally) scenarioDiagram.dataset.phase = 'dead-letter';
}

function advanceScenario(attempt, sending) {
  if (attempt === maxScenarioAttempts && !sending) {
    finishScenario(true);
    return;
  }
  renderScenarioPhase(attempt, sending);
  if (sending) {
    scenarioTimer = window.setTimeout(() => advanceScenario(attempt, false), 1150);
  } else {
    const waitForNextAttempt = [1550, 2350, 2700][attempt];
    scenarioTimer = window.setTimeout(() => advanceScenario(attempt + 1, true), waitForNextAttempt);
  }
}

function runScenario(index) {
  scenarioObserver?.disconnect();
  window.clearTimeout(scenarioTimer);
  scenarioDiagram.dataset.playing = 'false';
  prepareScenario(index);
  if (routeMotion.matches) {
    if (scenarioDiagram.dataset.phase === 'queued') void scenarioDiagram.offsetWidth;
    scenarioDiagram.dataset.playing = 'true';
    scenarioPlayback.textContent = 'Skip animation';
    advanceScenario(0, false);
  } else {
    finishScenario();
  }
}

scenarioSelector.addEventListener('click', event => {
  const choice = event.target.closest('[data-scenario]');
  if (choice) runScenario(Number(choice.dataset.scenario));
});
scenarioPlayback.addEventListener('click', () => {
  if (scenarioDiagram.dataset.playing === 'true') finishScenario();
  else runScenario(scenarioIndex);
});

scenarioDiagram.querySelectorAll('.scenario-delivery, .scenario-queue-footer').forEach(el => { el.hidden = false; });
scenarioPlayback.hidden = !routeMotion.matches;
if (routeMotion.matches && 'IntersectionObserver' in window) {
  prepareScenario(scenarioIndex);
  renderScenarioPhase(0, false);
  scenarioPlayback.textContent = 'Play animation';
  scenarioObserver = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) runScenario(scenarioIndex);
  }, { threshold: 0.50 });
  scenarioObserver.observe(scenarioDiagram);
} else {
  runScenario(scenarioIndex);
}

routeMotion.addEventListener('change', () => {
  scenarioPlayback.hidden = !routeMotion.matches;
  if (routeMotion.matches) return;
  scenarioObserver?.disconnect();
  finishScenario();
});



const copyStatus = document.querySelector('#copy-status');
const examples = JSON.parse(document.querySelector('#quickstart-data').textContent);
examples.curl = {
  publish: {
    file: 'publish.sh',
    setup: 'Run this command in a shell with cURL installed.',
    code: document.querySelector('#sample-code').textContent.trim()
  }
};
const quickstart = document.querySelector('#quickstart');
const languagePicker = document.querySelector('#quickstart-language');
const code = document.querySelector('#quickstart-code');
let step = 'receive';

// Match the syntax used by the built-in examples.
const codeTokens = {
  comment: /\/\/[^\r\n]*|\/\*[\s\S]*?\*\//,
  regexp: /\/\^(?:\\.|\[[^\]\r\n]*\]|[^/\\\r\n])+\/[dgimsuvy]*/,
  string: /"""[\s\S]*?"""|\$?@"(?:[^"]|"")*"|\$?"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'/,
  keyword: /<\?php|\b(?:as|async|await|boolean|byte|catch|class|const|def|else|except|false|final|finally|for|from|function|if|import|in|is|let|long|new|not|null|or|out|package|private|public|raise|return|static|string|throw|throws|true|try|use|using|var|void|with)\b/,
  number: /\b\d[\d_]*(?:\.\d[\d_]*)?\b/,
  call: /\b[A-Za-z_$][\w$]*(?=\s*\()/,
  type: /\b(?:[A-Z][a-z][\w]*|JSON|SHA256|UTF8)\b/
};
const tokenPattern = new RegExp(
  Object.entries(codeTokens).map(([kind, pattern]) => '(?<' + kind + '>' + pattern.source + ')').join('|'),
  'g'
);

function highlightExample(source) {
  const fragment = document.createDocumentFragment();
  let position = 0;
  for (const match of source.matchAll(tokenPattern)) {
    fragment.append(source.slice(position, match.index));
    const token = document.createElement('span');
    const kind = Object.keys(match.groups).find(key => match.groups[key] !== undefined);
    token.className = 'code-' + kind;
    token.textContent = match[0];
    fragment.append(token);
    position = match.index + match[0].length;
  }
  fragment.append(source.slice(position));
  code.replaceChildren(fragment);
}

function showExample() {
  const languageExamples = examples[languagePicker.value];
  const activeStep = languageExamples[step] ? step : 'publish';
  const example = languageExamples[activeStep];
  document.querySelector('#receiver-prereq').hidden = activeStep !== 'receive';
  document.querySelector('#publish-prereq').hidden = activeStep !== 'publish';
  document.querySelector('#quickstart-file').textContent = example.file;
  document.querySelector('#quickstart-setup').textContent = example.setup;
  highlightExample(example.code);
  code.parentElement.scrollTo(0, 0);
  quickstart.querySelector('[data-copy] span').textContent = 'Copy';
  for (const button of quickstart.querySelectorAll('[data-step]')) {
    button.hidden = !languageExamples[button.dataset.step];
    button.setAttribute('aria-pressed', String(button.dataset.step === activeStep));
  }
}

quickstart.addEventListener('click', event => {
  const button = event.target.closest('[data-step]');
  if (!button || button.hidden || button.getAttribute('aria-pressed') === 'true') return;
  step = button.dataset.step;
  showExample();
});
languagePicker.addEventListener('change', showExample);
showExample();
quickstart.hidden = false;

for (const button of document.querySelectorAll('[data-copy]')) {
  const label = button.querySelector('span');
  const sample = document.getElementById(button.dataset.copy);
  let timer;
  button.addEventListener('click', async () => {
    clearTimeout(timer);
    try {
      await navigator.clipboard.writeText(sample.textContent.trim());
      label.textContent = 'Copied';
      copyStatus.textContent = 'API example copied.';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(sample);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      label.textContent = 'Selected';
      copyStatus.textContent = 'API example selected for manual copying.';
    }
    timer = setTimeout(() => { label.textContent = 'Copy'; }, 2600);
  });
}

if ('ResizeObserver' in window) {
  const header = document.querySelector('.site-header');
  const syncHeaderOffset = () => {
    document.documentElement.style.setProperty('--header-offset', header.offsetHeight + 'px');
  };
  syncHeaderOffset();
  new ResizeObserver(syncHeaderOffset).observe(header);
}
