import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAssistant, manuals } from '../assistant.mjs';

const request = { inquiry: 'Can I still use this?', image_base64: 'fixture' };

test('scopes retrieval, checks the evidence, and cites verbatim manual guidance', async () => {
  const assist = createAssistant({
    async ask(kind, _, input, image) {
      if (kind === 'vision') {
        assert.equal(image, request.image_base64);
        return { manual_id: 'gpu', confidence: 'high', device: 'GPU', component: 'Fan', symptom: 'Missing blade' };
      }
      assert.deepEqual(input.evidence.map(item => item.page), [2]);
      return { page: 2, focus: 'remedy' };
    },
    async embed(input) {
      if (input.length === 1) return [[1, 0]];
      assert.ok(input[0].includes('GPU'));
      assert.ok(input[1].includes('Damaged cooling fan'));
      return input.map((_, index) => index === 1 ? [1, 0] : [0, 1]);
    }
  });
  const result = await assist(request);
  assert.equal(result.status, 'ok');
  assert.equal(result.answer.remedy, manuals.find(item => item.id === 'gpu').sections[1].remedy + ' [1]');
  assert.equal(result.answer.reply, result.answer.safety_warnings);
  assert.equal(result.sources[0].page, 2);
  assert.ok(result.diagnostics.retrieval_attempts[0].matches.every(match => match.manual_id === 'gpu'));
});

test('an unknown object returns a question without searching a manual', async () => {
  const assist = createAssistant({
    async ask() { return { manual_id: 'unknown', confidence: 'low' }; },
    embed() { assert.fail('Unknown device should not be searched'); }
  });
  const result = await assist(request);
  assert.equal(result.status, 'needs_clarification');
  assert.ok(result.answer.question);
  assert.deepEqual(result.sources, []);
});

for (const recheckedId of ['blower', 'gpu']) {
  test('blocks a blower photo with a GPU inquiry when the recheck reports ' + recheckedId, async () => {
    let inspections = 0;
    const assist = createAssistant({
      async ask(kind, _, input, image) {
        assert.equal(kind, 'vision');
        assert.deepEqual(Object.keys(input), ['choices']);
        assert.equal(image, request.image_base64);
        const manual_id = inspections++ === 0 ? 'blower' : recheckedId;
        return { manual_id, confidence: 'high', device: manual_id, component: 'Fan', symptom: 'Unclear' };
      },
      embed() { assert.fail('A device conflict must stop before retrieval'); }
    });
    const result = await assist({ ...request, inquiry: 'How do I change this GPU fan?' });
    assert.equal(inspections, 2);
    assert.equal(result.status, 'needs_clarification');
    assert.equal(result.diagnostics.manual_id, null);
    assert.deepEqual(result.sources, []);
    assert.deepEqual(result.diagnostics.retrieval_attempts, []);
    assert.match(result.answer.question, recheckedId === 'blower' ? /leaf blower.*graphics card/i : /could not verify it/i);
  });
}

test('idle fan guidance requires an inquiry about fan behavior', async () => {
  const assist = createAssistant({
    async ask(kind, _, input) {
      if (kind === 'vision') {
        return { manual_id: 'gpu', confidence: 'high', device: 'GPU', component: 'Fan', symptom: 'Unclear' };
      }
      return { page: input.evidence[0].page };
    },
    async embed(input) {
      if (input.length === 1) return [[1, 0]];
      return input.map((_, i) => i === 5 ? [1, 0] : i === 1 ? [1, 1] : [0, 1]);
    }
  });
  const damaged = await assist({ ...request, inquiry: 'A fan blade broke. Can I still use it?' });
  assert.equal(damaged.sources[0].page, 2);
  const idle = await assist({ ...request, inquiry: 'Why is the fan not spinning at idle?' });
  assert.equal(idle.sources[0].page, 6);
});

test('the same blower photo answers identification and repair questions differently', async () => {
  const assist = createAssistant({
    async ask(kind, _, input, image) {
      if (kind === 'vision') {
        assert.equal(image, request.image_base64);
        return { manual_id: 'blower', confidence: 'high', device: 'Leaf blower', component: 'Impeller', symptom: 'Debris' };
      }
      assert.equal(input.inquiry, 'What should I do about the debris here?');
      return { page: 2 };
    },
    async embed(input) {
      return input.length === 1 ? [[1, 0]] : input.map((_, i) => i === 1 ? [1, 0] : [0, 1]);
    }
  });
  const identification = await assist({ ...request, inquiry: 'what is this device' });
  assert.equal(identification.status, 'ok');
  assert.match(identification.answer.identification, /Corded Leaf Blower.*\[1\]/);
  assert.equal(identification.answer.remedy, undefined);
  assert.equal(identification.sources[0].page, 1);
  assert.deepEqual(identification.diagnostics.retrieval_attempts, []);

  const repair = await assist({ ...request, inquiry: 'What should I do about the debris here?' });
  assert.equal(repair.status, 'ok');
  assert.equal(repair.answer.identification, undefined);
  assert.equal(repair.sources[0].page, 2);
  assert.equal(repair.diagnostics.retrieval_attempts.length, 1);
});

test('weak retrieval triggers one refinement and rejects unsupported model citations', async () => {
  let queryCount = 0;
  const assist = createAssistant({
    async ask(kind, prompt) {
      if (kind === 'vision') return { manual_id: 'printer', confidence: 'high', device: 'FDM printer', symptom: 'unclear' };
      if (prompt.startsWith('Rewrite')) return { query: 'build plate first layer adhesion' };
      return { page: 99 };
    },
    async embed(input) {
      if (input.length > 1) return input.map(() => [1, 0]);
      queryCount++;
      return [queryCount === 1 ? [0, 1] : [1, 0]];
    }
  });
  const result = await assist(request);
  assert.equal(queryCount, 2);
  assert.equal(result.status, 'needs_clarification');
  assert.match(result.answer.question, /while loading filament, on the first layer, or later in the print/);
  assert.deepEqual(result.sources, []);
  const part = await assist({ ...request, inquiry: 'What is the Wi-Fi module part number?' });
  assert.equal(part.status, 'needs_clarification');
  assert.match(part.answer.question, /exact device model.*part label/);
  assert.deepEqual(part.sources, []);
});


test('resolves a vague blower procedure from visible attachments and clarifies an ambiguous part', async () => {
  let attachmentChecks = 0;
  const assist = createAssistant({
    async ask(kind, _, input, image) {
      assert.equal(image, request.image_base64);
      if (kind === 'vision') {
        return { manual_id: 'blower', confidence: 'high', device: 'Leaf blower', component: 'intake grille', symptom: 'unclear' };
      }
      attachmentChecks++;
      return { separate_tubes: true };
    },
    embed() { assert.fail('The photo supports the external tube instructions directly'); }
  });
  const part = await assist({ ...request, inquiry: 'What is the small fan found and joined?' });
  assert.equal(part.status, 'needs_clarification');
  assert.match(part.answer.question, /impeller.*short tubes/);
  assert.deepEqual(part.sources, []);
  assert.equal(attachmentChecks, 0);

  const repair = await assist({ ...request, inquiry: 'What is the procedure I should follow when I fix this?' });
  assert.equal(repair.status, 'ok');
  assert.equal(attachmentChecks, 1);
  assert.equal(repair.sources[0].page, 3);
  assert.match(repair.answer.reply, /cord unplugged.*refitting an external tube/);
});
