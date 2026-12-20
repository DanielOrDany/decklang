// @deck CLI.R37
// Ready rules for common features. Every recipe passes deck check right after it is created.
const R = {
  blank: {
    risk: 'normal',
    title: { en: 'Feature name', uk: 'Назва фічі' },
    why: { en: 'What problem does this solve, and for whom?', uk: 'Яку проблему це вирішує і для кого?' },
    rules: [{ en: 'One clear statement of how it must work.', uk: 'Одне чітке речення про те, як це має працювати.', e: [['the starting situation', 'something happens', 'the result that anyone can check'], ['початкова ситуація', 'щось відбувається', 'результат, який будь-хто може перевірити']] }],
  },
  login: {
    risk: 'high',
    title: { en: 'Login', uk: 'Вхід' },
    why: { en: 'People get into their account, and nobody else does.', uk: 'Людина заходить у свій акаунт, і ніхто інший туди не потрапляє.' },
    rules: [
      { en: 'Login works only with the correct email and password.', uk: 'Увійти можна лише з правильними email і паролем.', e: [['an account exists', 'someone enters a wrong password', 'login is refused'], ['акаунт існує', 'хтось вводить неправильний пароль', 'вхід не відбувається']] },
      { en: 'After 5 failed attempts in a row, login is locked for 15 minutes.', uk: 'Після 5 невдалих спроб поспіль вхід блокується на 15 хвилин.', e: [['5 failed attempts in a row', 'the right password is entered a minute later', 'login is still locked'], ['5 невдалих спроб поспіль', 'через хвилину вводять правильний пароль', 'вхід усе ще заблоковано']] },
      { en: 'The error does not say whether the email exists.', uk: 'Повідомлення про помилку не каже, чи існує такий email.', e: [['an email that is not registered', 'someone tries to log in with it', 'they see the same message as for a wrong password'], ['email, якого немає в системі', 'хтось пробує з ним увійти', 'бачить те саме повідомлення, що й при неправильному паролі']] },
      { en: 'The password is stored only as a hash.', uk: 'Пароль зберігається лише як хеш.', e: [['a new account', 'an engineer looks at the database', 'the password itself is not there'], ['новий акаунт', 'інженер дивиться в базу даних', 'самого пароля там немає']] },
    ],
  },
  signup: {
    risk: 'high',
    title: { en: 'Sign-up', uk: 'Реєстрація' },
    why: { en: 'A new person creates an account by themselves.', uk: 'Нова людина сама створює акаунт.' },
    rules: [
      { en: 'Sign-up needs an email and a password.', uk: 'Для реєстрації потрібні email і пароль.', kids: [{ en: 'The password has at least 8 characters.', uk: 'Пароль має щонайменше 8 символів.' }], e: [['the sign-up form', 'someone enters a password of 5 characters', 'they see "At least 8 characters"'], ['форма реєстрації', 'хтось вводить пароль із 5 символів', 'бачить «Щонайменше 8 символів»']], to: 'R1.1' },
      { en: 'One email has one account.', uk: 'На один email — один акаунт.', e: [['an account with this email exists', 'someone signs up with the same email', 'a second account is not created'], ['акаунт із цим email уже є', 'хтось реєструється з тим самим email', 'другий акаунт не створюється']] },
      { en: 'The person confirms the email with a link from a letter.', uk: 'Людина підтверджує email за посиланням із листа.', e: [['a new account', 'the person opens the link from the letter', 'the account becomes active'], ['новий акаунт', 'людина відкриває посилання з листа', 'акаунт стає активним']] },
      { en: 'The password is stored only as a hash.', uk: 'Пароль зберігається лише як хеш.', e: [['a new account', 'an engineer looks at the database', 'the password itself is not there'], ['новий акаунт', 'інженер дивиться в базу даних', 'самого пароля там немає']] },
    ],
  },
  form: {
    risk: 'normal',
    title: { en: 'Form', uk: 'Форма' },
    why: { en: 'A person sends us information without mistakes.', uk: 'Людина надсилає нам дані без помилок.' },
    rules: [
      { en: 'Required fields are marked.', uk: 'Обов\'язкові поля позначено.', e: [['the form is open', 'the person looks at it', 'every required field has a mark'], ['форму відкрито', 'людина дивиться на неї', 'кожне обов\'язкове поле має позначку']] },
      { en: 'A field with a mistake says what is wrong next to it.', uk: 'Поле з помилкою показує поруч, що не так.', e: [['the form is open', 'the person leaves a required field empty and sends it', 'the message is next to that field'], ['форму відкрито', 'людина лишає обов\'язкове поле порожнім і надсилає', 'повідомлення стоїть поруч із цим полем']] },
      { en: 'What was entered stays after a mistake.', uk: 'Після помилки введене не зникає.', e: [['a form with one mistake', 'the person sends it', 'all other fields keep their text'], ['форма з однією помилкою', 'людина надсилає її', 'інші поля зберігають свій текст']] },
      { en: 'After sending, the person sees a confirmation.', uk: 'Після надсилання людина бачить підтвердження.', e: [['a correct form', 'the person sends it', 'they see that it was received'], ['правильно заповнена форма', 'людина надсилає її', 'бачить, що її отримано']] },
    ],
  },
  booking: {
    risk: 'normal',
    title: { en: 'Booking', uk: 'Запис' },
    why: { en: 'A client books a time without calling.', uk: 'Клієнт записується без дзвінка.' },
    rules: [
      { en: 'The client sees only free time.', uk: 'Клієнт бачить лише вільний час.', kids: [{ en: 'Taken time is not shown at all.', uk: 'Зайнятий час не показується взагалі.' }], e: [['14:00 is already taken', 'the client opens the schedule', '14:00 is not in the list'], ['о 14:00 уже є запис', 'клієнт відкриває розклад', 'часу 14:00 немає у списку']], to: 'R1.1' },
      { en: 'A booking needs a name and a phone number.', uk: 'Для запису потрібні ім\'я і телефон.', e: [['the booking form', 'the client leaves the phone empty', 'the booking is not made'], ['форма запису', 'клієнт лишає телефон порожнім', 'запис не створюється']] },
      { en: 'After booking, the client sees the date and the time.', uk: 'Після запису клієнт бачить дату й час.', e: [['the client chose a free time', 'they book it', 'they see the date and the time'], ['клієнт обрав вільний час', 'записується', 'бачить дату й час']] },
      { en: 'A booking can be cancelled up to 3 hours before.', uk: 'Скасувати запис можна не пізніше ніж за 3 години.', e: [['2 hours are left before the booking', 'the client presses Cancel', 'the booking stays, and they see whom to call'], ['до запису лишилось 2 години', 'клієнт натискає «Скасувати»', 'запис лишається, і клієнт бачить, кому зателефонувати']] },
    ],
  },
  payment: {
    risk: 'high',
    title: { en: 'Payment', uk: 'Оплата' },
    why: { en: 'A client pays safely, and we never see the card.', uk: 'Клієнт безпечно платить, а ми не бачимо картки.' },
    rules: [
      { en: 'Payment goes only through a payment service. We never store the card number.', uk: 'Оплата йде лише через платіжний сервіс. Номер картки ми не зберігаємо.', e: [['a client paid', 'an engineer looks at our database', 'there is no card number'], ['клієнт оплатив', 'інженер дивиться в нашу базу даних', 'номера картки там немає']] },
      { en: 'The client sees the amount before paying.', uk: 'Клієнт бачить суму до оплати.', e: [['a client in the basket', 'they press Pay', 'the amount is shown before the card form'], ['клієнт у кошику', 'натискає «Оплатити»', 'сума видна до форми картки']] },
      { en: 'An order is paid only after the payment service confirms it.', uk: 'Замовлення оплачено лише після підтвердження платіжного сервісу.', e: [['the payment service refused the payment', 'the client returns to the shop', 'the order is not paid'], ['платіжний сервіс відхилив оплату', 'клієнт повертається на сайт', 'замовлення не оплачено']] },
      { en: 'A refund goes back to the same card.', uk: 'Повернення коштів іде на ту саму картку.', e: [['a paid order', 'the shop makes a refund', 'the money goes to the card that paid'], ['оплачене замовлення', 'магазин повертає кошти', 'гроші йдуть на картку, з якої платили']] },
    ],
  },
  admin: {
    risk: 'high',
    title: { en: 'Admin area', uk: 'Адмінка' },
    why: { en: 'The team manages the service, and only the team.', uk: 'Команда керує сервісом, і лише команда.' },
    rules: [
      { en: 'Only people with the admin role open the admin area.', uk: 'Адмінку відкривають лише люди з роллю адміністратора.', e: [['a person without the admin role', 'they open the admin address', 'access is refused'], ['людина без ролі адміністратора', 'відкриває адресу адмінки', 'доступ заборонено']] },
      { en: 'Every change in the admin area is written to a log: who, what and when.', uk: 'Кожна зміна в адмінці записується в журнал: хто, що й коли.', e: [['an admin', 'they change a price', 'the log shows who, what and when'], ['адміністратор', 'змінює ціну', 'у журналі видно хто, що й коли']] },
      { en: 'An admin cannot take the admin role away from themselves.', uk: 'Адміністратор не може забрати роль адміністратора сам у себе.', e: [['the only admin', 'they try to remove their own role', 'the role stays'], ['єдиний адміністратор', 'пробує забрати роль сам у себе', 'роль лишається']] },
    ],
  },
}
export const RECIPES = Object.keys(R).filter(k => k !== 'blank')

const HEAD = {
  en: { why: 'Why', rules: 'Rules', decisions: 'Decisions', questions: 'Questions', words: ['Given', 'When', 'Then'], expects: 'Expectations' },
  uk: { why: 'Навіщо', rules: 'Правила', decisions: 'Рішення', questions: 'Питання', words: ['Коли:', 'Дія:', 'Результат:'], expects: 'Очікування' },
}

export function recipe(name = 'blank', lang = 'en', id) {
  const r = R[name], h = HEAD[lang], li = lang === 'uk' ? 1 : 0
  const rules = r.rules.flatMap((x, i) => [`R${i + 1}. ${x[lang]}`, ...(x.kids || []).map((k, j) => `  R${i + 1}.${j + 1}. ${k[lang]}`)])
  const design = `---\nid: ${id}\nstatus: draft\nowner:\nreviewed_by:\nrisk: ${r.risk}\ncode:\n---\n\n# ${r.title[lang]}\n\n## ${h.why}\n${r.why[lang]}\n\n## ${h.rules}\n${rules.join('\n')}\n\n## ${h.decisions}\n\n## ${h.questions}\n`
  const items = r.rules.map((x, i) => {
    const [g, w, t] = x.e[li]
    return `## E${i + 1} -> ${x.to ? x.to.replace(/^R1/, `R${i + 1}`) : `R${i + 1}`}\n${h.words[0]} ${g}\n${h.words[1]} ${w}\n${h.words[2]} ${t}\n`
  })
  const expect = `---\ndesign: ${id}\nowner:\n---\n\n# ${h.expects}: ${r.title[lang]}\n\n${items.join('\n')}`
  return { 'design.deck': design, 'expect.deck': expect }
}
