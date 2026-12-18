const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

async function exerciseCards({ app, page, expect, dataDir, addContext, addCampaign, firstContext }) {
  const card = page.locator('#context-card');
  const entry = page.locator('#entry-dialog');
  const button = name => page.getByRole('button', { name, exact: true });
  const cardButton = name => card.getByRole('button', { name, exact: true });
  const entryButton = name => entry.getByRole('button', { name, exact: true });
  const image = card.locator('#context-card-image');
  const title = card.locator('#context-card-title');
  const setFile = filename => app.evaluate(({ dialog }, selected) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [selected] });
  }, filename);

  async function addRule(name, text) {
    await cardButton('Добавить правило').click();
    await entry.getByLabel('Название правила').fill(name);
    await entry.getByLabel('Текст правила').fill(text);
    await entryButton('Сохранить правило').click();
    await expect(entry).toBeHidden();
  }

  async function cover(name, color, jpeg = false) {
    const bytes = await app.evaluate(({ nativeImage }, [color, jpeg]) => {
      const buffer = Buffer.from(Array.from({ length: 64 * 32 }, () => [...color, 255]).flat());
      const image = nativeImage.createFromBitmap(buffer, { width: 64, height: 32 });
      return (jpeg ? image.toJPEG(86) : image.toPNG()).toString('base64');
    }, [color, jpeg]);
    const filename = path.join(dataDir, name + (jpeg ? '.jpg' : '.png'));
    fs.writeFileSync(filename, Buffer.from(bytes, 'base64'));
    await setFile(filename);
    await cardButton('Выбрать обложку…').click();
    await expect(entry.getByText('Предпросмотр обложки')).toBeVisible();
    await expect(entry.locator('img')).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
    await expect(image).toHaveAttribute('data-custom', 'false');
    await entryButton('Сохранить обложку').click();
    await expect(entry).toBeHidden();
    await expect(image).toHaveAttribute('data-custom', 'true');
    const saved = await image.getAttribute('src');
    fs.renameSync(filename, filename + '.moved');
    return saved;
  }

  await button('Карточка сеттинга: Пролив').click();
  await expect(title).toHaveText('Пролив');
  await expect(card).toContainText('Система Тестовая система');
  await cardButton('Редактировать карточку').click();
  await entry.getByLabel('Описание').fill('Морской лёд задержал паромы.\n\nПричалы заледенели.');
  await entryButton('Сохранить карточку').click();
  await expect(card.locator('.context-card-description .context-copy')).toHaveJSProperty('textContent', 'Морской лёд задержал паромы.\n\nПричалы заледенели.');
  await addRule('Пропуск зимой', 'Старый текст');
  const bad = path.join(dataDir, 'not-a-cover.png');
  fs.writeFileSync(bad, '<svg onload="bad"></svg>');
  await setFile(bad);
  await cardButton('Выбрать обложку…').click();
  await expect(card.locator('#context-card-error')).toContainText('Выберите читаемый JPEG или PNG');
  const settingCover = await cover('cover-setting', [105, 80, 10]);

  await cardButton('Карточка кампании: Первая').click();
  await expect(title).toHaveText('Первая');
  await expect(card).toContainText('Сеттинг «Пролив»');
  await expect(card.locator('.context-rule-section').first()).toContainText('Пропуск зимой');
  assert.equal(await card.locator('.context-rule-section').first().getByRole('button', { name: /Редактировать правило/ }).count(), 0);
  await cardButton('Редактировать карточку').click();
  await entry.getByLabel('Название').fill('Первая встреча');
  await entry.getByLabel('Описание').fill('Первый вечер\nВторая строка');
  await entryButton('Сохранить карточку').click();
  await expect(title).toHaveText('Первая встреча');
  await cardButton('Редактировать карточку').click();
  await entry.getByLabel('Название').fill('Первая');
  await entryButton('Сохранить карточку').click();
  await expect(title).toHaveText('Первая');
  await addRule('Темп первой', 'Локальная заметка <img src="noise">\nВторая строка');
  await expect(card.locator('.context-rule img')).toHaveCount(0);
  const firstCover = await cover('cover-first', [20, 90, 150], true);
  assert.notEqual(firstCover, settingCover);

  await cardButton('Назад').click();
  await cardButton('Карточка кампании: Вторая').click();
  await expect(card).toContainText('Пропуск зимой');
  await expect(card).not.toContainText('Темп первой');
  await addRule('Темп второй', 'Только вторая');
  const secondCover = await cover('cover-second', [190, 30, 25]);
  assert.notEqual(secondCover, firstCover);
  await cardButton('Удалить обложку').click();
  await entryButton('Удалить обложку').click();
  await expect(image).toHaveAttribute('data-custom', 'false');
  const restoredSecond = await cover('cover-second-restored', [190, 30, 25]);
  assert.equal(secondCover, restoredSecond);
  await cardButton('К правилам сеттинга: Пролив').click();
  await cardButton('Редактировать правило: Пропуск зимой').click();
  await entry.getByLabel('Текст правила').fill('Изменение видят обе кампании');
  await entryButton('Сохранить правило').click();
  await cardButton('Назад').click();
  await expect(card).toContainText('Изменение видят обе кампании');
  await cardButton('Назад').click();
  await cardButton('Карточка кампании: Первая').click();
  await expect(card).toContainText('Изменение видят обе кампании');
  await expect(card).not.toContainText('Темп второй');
  await cardButton('К правилам сеттинга: Пролив').click();
  await cardButton('Удалить правило: Пропуск зимой').click();
  await expect(entry).toContainText('всех кампаний');
  await entryButton('Удалить правило').click();
  await cardButton('Назад').click();
  await expect(card).not.toContainText('Пропуск зимой');
  await cardButton('Назад').click();
  await cardButton('Карточка кампании: Вторая').click();
  await expect(card).not.toContainText('Пропуск зимой');
  await expect(card).toContainText('Темп второй');
  await cardButton('К правилам сеттинга: Пролив').click();
  await addRule('Течение Пролива', 'Общее правило для игры');
  await expect(image).toHaveAttribute('src', settingCover);
  await button('Закрыть карточку').click();
  await expect(page.locator('#campaign-select option:checked')).toHaveText('Первая');
  await expect(page.locator('.campaign-card.active img')).toHaveAttribute('data-custom', 'true');

  await addContext('Добавить сеттинг', 'Создать сеттинг', 'Залив', 'Другой сеттинг системы');
  await addCampaign('Третья');
  await button('Карточка кампании: Третья').click();
  await expect(card).toContainText('Сеттинг «Залив»');
  await expect(card).not.toContainText('Течение Пролива');
  await expect(card).not.toContainText('Темп первой');
  await expect(image).toHaveAttribute('data-custom', 'false');
  await button('Закрыть карточку').click();
  await page.locator('#setting-select').selectOption(firstContext.setting);
  await page.locator('#campaign-select').selectOption(firstContext.campaign);
  await expect(page.locator('#campaign-select option:checked')).toHaveText('Первая');
  return { settingCover, firstCover, secondCover };
}

async function checkQuickRules(page, expect) {
  const more=page.locator('[popovertarget=bar-more]');
  await more.click();
  const button = page.getByRole('button', { name: 'Особые правила', exact: true });
  const card = page.locator('#context-card');
  await button.click();
  await expect(card.locator('#context-card-title')).toHaveText('Особые правила');
  await expect(card).toContainText('Течение Пролива');
  await expect(card).toContainText('Темп первой');
  await expect(card.getByRole('button', { name: 'Добавить правило' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
  await expect(more).toBeFocused();
  await expect(page.locator('#timer-toggle')).toHaveAttribute('aria-pressed', 'true');
}

module.exports = { exerciseCards, checkQuickRules };
