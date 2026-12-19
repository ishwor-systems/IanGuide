const byId = id => document.getElementById(id);
const form = byId('assist');
const file = byId('photo');
const choosePhoto = byId('choose-photo');
const photoArea = byId('photo-area');
const inquiry = byId('inquiry');
const useExample = byId('use-example');
const caseSelect = byId('cases');
const preview = byId('preview');
const result = byId('result');
const status = byId('status');
const trace = byId('diagnostics');
let photo, objectUrl, activeCase, running = false;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function setPhoto(blob, caseValue = '') {
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  photo = blob;
  objectUrl = blob ? URL.createObjectURL(blob) : undefined;
  if (objectUrl) preview.src = objectUrl;
  else preview.removeAttribute('src');
  preview.hidden = !blob;
  choosePhoto.textContent = blob ? 'Change photo' : 'Choose photo';
  activeCase = caseValue;
  caseSelect.value = caseValue;
  useExample.hidden = caseValue === '';
}

function message(label, text) {
  status.textContent = label;
  result.replaceChildren(element('p', text, 'message'));
  trace.hidden = true;
}

function pending(value) {
  running = value;
  for (const control of [file, choosePhoto, inquiry, useExample, byId('submit')]) control.disabled = value;
  caseSelect.disabled = value || caseSelect.options.length < 2;
}

function show(data) {
  if (data.status === 'needs_clarification') {
    message('Needs clarification', data.answer.question);
  } else {
    if (data.answer.identification) {
      status.textContent = 'Device identified';
      result.replaceChildren(element('p', data.answer.identification, 'message'));
    } else {
      status.textContent = 'Guidance found';
      const guidance = element('div', undefined, 'guidance');
      const warning = element('article', undefined, 'warning');
      warning.append(element('h3', 'Safety note'), element('p', data.answer.safety_warnings));
      guidance.append(element('p', data.answer.reply));
      if (data.answer.reply !== data.answer.safety_warnings) guidance.append(warning);
      result.replaceChildren(guidance);
    }
    for (const [index, source] of data.sources.entries()) {
      const block = element('div', undefined, 'source');
      const manual = data.diagnostics?.manual_title || source.manual_id;
      const pdfUrl = data.diagnostics?.manual_pdf_url;
      const title = element('p', '[' + (index + 1) + '] ' + manual, 'source-title');
      const section = element('p', source.section + ' \u00b7 Page ' + source.page, 'source-section');
      const excerpt = element('details', undefined, 'source-excerpt');
      excerpt.append(element('summary', 'Read manual excerpt'), element('p', source.excerpt));
      block.append(title, section);
      if (pdfUrl) {
        const link = element('a', 'Open PDF to page ' + source.page, 'source-link');
        link.href = pdfUrl + '#page=' + source.page;
        link.target = '_blank';
        link.rel = 'noopener';
        block.append(link);
      }
      block.append(excerpt);
      result.append(block);
    }
  }
  trace.hidden = !data.diagnostics;
  byId('trace').replaceChildren(element('pre', JSON.stringify(data.diagnostics, null, 2), 'trace'));
}

async function imagePayload(blob) {
  if (activeCase) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = () => reject(new Error('The showcase photo could not be read.'));
      reader.readAsDataURL(blob);
    });
  }
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, 768 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.88).split(',')[1];
}

function selectFile(selected) {
  if (!selected || running) return;
  if (!/^image\/(jpeg|png|webp)$/.test(selected.type) &&
      (selected.type || !/\.(jpe?g|png|webp)$/i.test(selected.name))) {
    message('Input needed', 'Choose a JPEG, PNG, or WebP photo.');
    return;
  }
  setPhoto(selected);
  message('Awaiting input', 'Submit the photo and question to check the manuals.');
}

choosePhoto.addEventListener('click', () => file.click());
file.addEventListener('change', () => {
  selectFile(file.files[0]);
  file.value = '';
});
photoArea.addEventListener('dragover', event => event.preventDefault());
photoArea.addEventListener('drop', event => {
  event.preventDefault();
  selectFile(event.dataTransfer?.files[0]);
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (running) return;
  const question = inquiry.value.trim();
  if (!photo || !question) return message('Input needed', 'Choose a photo and enter a short question.');
  pending(true);
  message('Checking manuals', 'Inspecting the photo and checking the matching manual. The first run may take a few minutes.');
  try {
    const response = await fetch('/api/v1/assist/diagnostics', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inquiry: question, image_base64: await imagePayload(photo) })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message);
    show(data);
  } catch (error) {
    message('Could not run', error.message);
  } finally {
    pending(false);
  }
});

try {
  const response = await fetch('/cases.json');
  if (!response.ok) throw new Error('Showcase cases could not load.');
  const cases = await response.json();
  for (const [index, test] of cases.entries()) {
    const option = element('option', test.title);
    option.value = String(index);
    caseSelect.append(option);
  }
  caseSelect.disabled = running || cases.length === 0;
  useExample.addEventListener('click', () => {
    inquiry.value = cases[Number(activeCase)].inquiry;
    inquiry.focus();
    inquiry.setSelectionRange(inquiry.value.length, inquiry.value.length);
  });
  caseSelect.addEventListener('change', async () => {
    const value = caseSelect.value;
    if (running || value === '') return;
    const test = cases[Number(value)];
    const hadFocus = document.activeElement === caseSelect;
    pending(true);
    try {
      const asset = await fetch(test.photo);
      if (!asset.ok) throw new Error('This case photo could not load.');
      setPhoto(await asset.blob(), value);
      file.value = '';
      inquiry.value = '';
      message('Case loaded', 'Type your own question about the photo or use the sample question.');
    } catch (error) {
      caseSelect.value = activeCase ?? '';
      message('Could not load', error.message);
    } finally {
      pending(false);
      if (hadFocus && document.activeElement === document.body) caseSelect.focus();
    }
  });
} catch (error) {
  caseSelect.options[0].textContent = error.message;
}

