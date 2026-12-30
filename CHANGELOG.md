# Changelog

## [0.2.15](https://github.com/hexlet-volunteers/runit/compare/v0.2.14...v0.2.15) (2026-12-30)


### Bug Fixes

* права разжалованного админа, подмена домена в oEmbed и сбои раннера ([#1035](https://github.com/hexlet-volunteers/runit/issues/1035)) ([6d0c8de](https://github.com/hexlet-volunteers/runit/commit/6d0c8de621e765a91a70021701b1ebbebcd012fe))

## [0.2.14](https://github.com/hexlet-volunteers/runit/compare/v0.2.13...v0.2.14) (2026-12-30)


### Bug Fixes

* **ci:** засчитывать проверки релизного PR ([#1034](https://github.com/hexlet-volunteers/runit/issues/1034)) ([d3b57b7](https://github.com/hexlet-volunteers/runit/commit/d3b57b7c8e42783dc37102f6c4717c43aa80e0f3))
* **ci:** проверять релизы до выпуска и обновить уязвимые dev-зависимости ([#1031](https://github.com/hexlet-volunteers/runit/issues/1031)) ([e7f4ce5](https://github.com/hexlet-volunteers/runit/commit/e7f4ce5c12edea2e18bc0b53f608b8a4582c3667))
* **frontend:** не терять правки в редакторе сниппета ([#1027](https://github.com/hexlet-volunteers/runit/issues/1027)) ([8f5c4e7](https://github.com/hexlet-volunteers/runit/commit/8f5c4e7305e8b40920c87b7ea79f212c93408ca3))
* **frontend:** открывать чужие сниппеты «по ссылке» в редакторе ([#1030](https://github.com/hexlet-volunteers/runit/issues/1030)) ([41a488d](https://github.com/hexlet-volunteers/runit/commit/41a488d9acc3e23509f5aa34168c964e5702eb63))
* **security:** закрыть обход лимитов и проверки CSRF ([#1028](https://github.com/hexlet-volunteers/runit/issues/1028)) ([8ca567a](https://github.com/hexlet-volunteers/runit/commit/8ca567ade4adf6c0f8f626a2dedf807ec8a12419))
* ответ на занятое имя, кеш после выхода и асинхронный вывод JavaScript ([#1029](https://github.com/hexlet-volunteers/runit/issues/1029)) ([da5322f](https://github.com/hexlet-volunteers/runit/commit/da5322fe452adc02356517e84fd24fc11f6946c0))


### Miscellaneous

* **frontend:** исправить замечания ESLint и запускать его в CI ([#1032](https://github.com/hexlet-volunteers/runit/issues/1032)) ([d8e1337](https://github.com/hexlet-volunteers/runit/commit/d8e13370a2c19a006f2ccfc15b4c0c2a5cba827d))

## [0.2.13](https://github.com/hexlet-volunteers/runit/compare/v0.2.12...v0.2.13) (2026-12-30)


### Build System

* **ts:** связать проекты через references, перейти на TypeScript 6 и NodeNext ([#1018](https://github.com/hexlet-volunteers/runit/issues/1018)) ([56ec334](https://github.com/hexlet-volunteers/runit/commit/56ec33492a9a1c4285ca2c515c3c8f986b9cac6a))

## [0.2.12](https://github.com/hexlet-volunteers/runit/compare/v0.2.11...v0.2.12) (2026-12-30)


### Bug Fixes

* **snippets:** генерировать короткий код и слаг через node:crypto ([#1017](https://github.com/hexlet-volunteers/runit/issues/1017)) ([8a03637](https://github.com/hexlet-volunteers/runit/commit/8a03637622812c494600625946166fee935a8aff))


### Build System

* **deps-dev:** bump postcss-selector-parser from 7.1.7 to 7.2.1 in /frontend ([#1021](https://github.com/hexlet-volunteers/runit/issues/1021)) ([ef8bbe3](https://github.com/hexlet-volunteers/runit/commit/ef8bbe3768fba3d339a9056d2678517c7f23d1ce))
* **deps-dev:** bump vite from 7.3.7 to 7.3.8 in /frontend ([#1020](https://github.com/hexlet-volunteers/runit/issues/1020)) ([6e495ed](https://github.com/hexlet-volunteers/runit/commit/6e495ed95e46d81da513f7448d21b548f479335b))
* **deps-dev:** bump vite from 8.3.5 to 8.4.4 ([#1019](https://github.com/hexlet-volunteers/runit/issues/1019)) ([6df0602](https://github.com/hexlet-volunteers/runit/commit/6df0602165cbbb2cc6dbff288184e3af1d9e4af9))
* **deps:** bump semver from 7.8.5 to 7.8.6 ([#1022](https://github.com/hexlet-volunteers/runit/issues/1022)) ([dbf516a](https://github.com/hexlet-volunteers/runit/commit/dbf516a2586aba391606a336ff7a22e44b1151f4))

## [0.2.11](https://github.com/hexlet-volunteers/runit/compare/v0.2.10...v0.2.11) (2026-12-03)


### Build System

* **deps-dev:** bump cross-spawn from 7.0.6 to 7.1.2 in /frontend ([#1014](https://github.com/hexlet-volunteers/runit/issues/1014)) ([3b47ae0](https://github.com/hexlet-volunteers/runit/commit/3b47ae02fe707269e90faad66828a3b939094657))
* **deps:** bump minimatch and @fastify/static ([#1015](https://github.com/hexlet-volunteers/runit/issues/1015)) ([7186068](https://github.com/hexlet-volunteers/runit/commit/7186068f107083f62efc041d3ddccee6bc5b6188))

## [0.2.10](https://github.com/hexlet-volunteers/runit/compare/v0.2.9...v0.2.10) (2026-12-03)


### Build System

* **deps:** bump react-router from 8.3.0 to 8.5.1 in /frontend ([#1012](https://github.com/hexlet-volunteers/runit/issues/1012)) ([6a6429f](https://github.com/hexlet-volunteers/runit/commit/6a6429f0594c3132f1b10755ea7ede13ca020d39))

## [0.2.9](https://github.com/hexlet-volunteers/runit/compare/v0.2.8...v0.2.9) (2026-11-23)


### Bug Fixes

* **snippets:** отклонять изменение видимости через updateSnippet ([#1004](https://github.com/hexlet-volunteers/runit/issues/1004)) ([ee0f347](https://github.com/hexlet-volunteers/runit/commit/ee0f3473efc9de6733828cdc1942916a17b4beea))

## [0.2.8](https://github.com/hexlet-volunteers/runit/compare/v0.2.7...v0.2.8) (2026-11-23)


### Build System

* **deps:** bump minimatch and @fastify/static ([#1009](https://github.com/hexlet-volunteers/runit/issues/1009)) ([b8f3016](https://github.com/hexlet-volunteers/runit/commit/b8f3016c6671918bfd171d38fdea6f5b0dce1749))

## [0.2.7](https://github.com/hexlet-volunteers/runit/compare/v0.2.6...v0.2.7) (2026-11-10)


### Miscellaneous

* **tests:** перенести тесты в __tests__ и исправить импорты ([#997](https://github.com/hexlet-volunteers/runit/issues/997)) ([05265d9](https://github.com/hexlet-volunteers/runit/commit/05265d918a0e8172771020a6c6bec94a292ffe8f))

## [0.2.6](https://github.com/hexlet-volunteers/runit/compare/v0.2.5...v0.2.6) (2026-11-01)


### Build System

* **deps-dev:** bump js-yaml from 4.3.1 to 4.3.2 in /frontend ([#988](https://github.com/hexlet-volunteers/runit/issues/988)) ([eafb5a6](https://github.com/hexlet-volunteers/runit/commit/eafb5a61785da608c21e45524634024f7f68a2f4))

## [0.2.5](https://github.com/hexlet-volunteers/runit/compare/v0.2.4...v0.2.5) (2026-11-01)


### Build System

* **deps-dev:** bump brace-expansion from 1.1.18 to 1.1.21 in /frontend ([#993](https://github.com/hexlet-volunteers/runit/issues/993)) ([22da290](https://github.com/hexlet-volunteers/runit/commit/22da290f05839af57fb3a854d25e965cb1f18323))
* **deps-dev:** bump browserslist from 4.25.4 to 4.29.5 in /frontend ([#982](https://github.com/hexlet-volunteers/runit/issues/982)) ([0ba8ba4](https://github.com/hexlet-volunteers/runit/commit/0ba8ba4255707b8a42f53f3bec23572227406581))
* **deps-dev:** bump postcss-selector-parser from 7.1.4 to 7.1.7 in /frontend ([#996](https://github.com/hexlet-volunteers/runit/issues/996)) ([3225deb](https://github.com/hexlet-volunteers/runit/commit/3225debe39353de958854158811649f275d4e9af))
* **deps-dev:** bump vite from 7.3.6 to 7.3.7 in /frontend ([#999](https://github.com/hexlet-volunteers/runit/issues/999)) ([f58ae3f](https://github.com/hexlet-volunteers/runit/commit/f58ae3fe293d3797a1dfc43fa721a783800a1f06))
* **deps:** bump @vitest/mocker, @vitest/coverage-v8 and vitest in /frontend ([#1003](https://github.com/hexlet-volunteers/runit/issues/1003)) ([8206dab](https://github.com/hexlet-volunteers/runit/commit/8206dab1a8a423738e74d2cca9bfdf85dc5a7e6c))
* **deps:** bump source-map-js from 1.2.1 to 1.2.2 in /frontend ([#1001](https://github.com/hexlet-volunteers/runit/issues/1001)) ([066c7c7](https://github.com/hexlet-volunteers/runit/commit/066c7c7571e2b5130532976d9e2ae40d36d2bd9a))

## [0.2.4](https://github.com/hexlet-volunteers/runit/compare/v0.2.3...v0.2.4) (2026-10-21)


### Features

* **auth:** проверка блокировки, логирование и очистка старых записей ([#858](https://github.com/hexlet-volunteers/runit/issues/858)-4-7) ([#977](https://github.com/hexlet-volunteers/runit/issues/977)) ([220491d](https://github.com/hexlet-volunteers/runit/commit/220491d3f85badc055d2ab3ed3043e28918a4964))


### Bug Fixes

* **security:** доверять прокси по адресу и обновить fastify до 5.12.7 ([#1002](https://github.com/hexlet-volunteers/runit/issues/1002)) ([ad15d3a](https://github.com/hexlet-volunteers/runit/commit/ad15d3a3b1133bdf9a45f486b7d298a21f3e533b))


### Miscellaneous

* **tests:** перевести тесты на vitest ([#984](https://github.com/hexlet-volunteers/runit/issues/984)) ([fc525de](https://github.com/hexlet-volunteers/runit/commit/fc525de4e6cb7d492380caca1b0630f4a9d3db92))


### Build System

* **deps-dev:** bump vite from 8.2.2 to 8.3.4 ([#998](https://github.com/hexlet-volunteers/runit/issues/998)) ([b9fe78a](https://github.com/hexlet-volunteers/runit/commit/b9fe78a3e6ab9387a741ba8cdd122cdf0b8c6350))

## [0.2.3](https://github.com/hexlet-volunteers/runit/compare/v0.2.2...v0.2.3) (2026-08-27)


### Features

* **auth:** счётчик неудачных попыток входа и логика блокировки ([#858](https://github.com/hexlet-volunteers/runit/issues/858)/2-3) ([#963](https://github.com/hexlet-volunteers/runit/issues/963)) ([e57016a](https://github.com/hexlet-volunteers/runit/commit/e57016a988d43a8ad250267b3c7c388386d4f794))
* **db:** add login_attempts table for failed login tracking ([#953](https://github.com/hexlet-volunteers/runit/issues/953)) ([872a804](https://github.com/hexlet-volunteers/runit/commit/872a8040d278c81ba680ba6c5381d0f66fabb0c0))


### Miscellaneous

* **agents:** скиллы mattpocock/skills в репозитории + make skills-update ([#972](https://github.com/hexlet-volunteers/runit/issues/972)) ([7e0fb41](https://github.com/hexlet-volunteers/runit/commit/7e0fb41e17c38dcd1d2415d4190c39f77f4154fc))
* **docs:** наполнить AGENTS.md правилами, которых нет в конфигах ([#974](https://github.com/hexlet-volunteers/runit/issues/974)) ([9488293](https://github.com/hexlet-volunteers/runit/commit/9488293d0139645d338f16f9b66092e9f97da2f3))
* **docs:** один абзац — одна строка в docs/agents ([#975](https://github.com/hexlet-volunteers/runit/issues/975)) ([077a414](https://github.com/hexlet-volunteers/runit/commit/077a414612dd8469d4c4841a59ab4238c5b07d06))
* **docs:** правило «абзац — одна строка» и весь маркдаун по нему ([#976](https://github.com/hexlet-volunteers/runit/issues/976)) ([49edebe](https://github.com/hexlet-volunteers/runit/commit/49edebe0b64646861c4919beed9ac4fb92798da1))
* **docs:** удалить CONTRIBUTING.md ([#964](https://github.com/hexlet-volunteers/runit/issues/964)) ([33c68fa](https://github.com/hexlet-volunteers/runit/commit/33c68fa946acccbd14e6fe292747af99ed7d76dc))

## [0.2.2](https://github.com/hexlet-volunteers/runit/compare/v0.2.1...v0.2.2) (2026-08-17)


### Bug Fixes

* **editor:** предупреждать о недоступном исполнении заранее ([#958](https://github.com/hexlet-volunteers/runit/issues/958)) ([7501f6f](https://github.com/hexlet-volunteers/runit/commit/7501f6f96ab87812111aaed5e0e900e787962416))
* **runner:** не путать сбой docker с несобранным образом ([#956](https://github.com/hexlet-volunteers/runit/issues/956)) ([e3a6a2d](https://github.com/hexlet-volunteers/runit/commit/e3a6a2df9ac9ac7dcb7a1764e7bee3e4ebdbc2d7))


### Performance Improvements

* **frontend:** убрать блокирующие Google Fonts и заглушку загрузки ([#960](https://github.com/hexlet-volunteers/runit/issues/960)) ([d88d0b3](https://github.com/hexlet-volunteers/runit/commit/d88d0b3cd0f3567b660b4852775db322b05992a3))

## [0.2.1](https://github.com/hexlet-volunteers/runit/compare/v0.2.0...v0.2.1) (2026-08-15)


### Features

* **ci:** выпуск версий через release-please, как в hexlet-basics ([#946](https://github.com/hexlet-volunteers/runit/issues/946)) ([bd5a5b5](https://github.com/hexlet-volunteers/runit/commit/bd5a5b5b8acf1dfb3947349a3d517c3910beb841))


### Bug Fixes

* **ci:** проверка типов в тестах не видела объявлений *.d.ts ([#945](https://github.com/hexlet-volunteers/runit/issues/945)) ([6e0d41d](https://github.com/hexlet-volunteers/runit/commit/6e0d41dbb72cfb9526a6f8bc7ce211bf1c7d7fe0))
* **ci:** убрать имя компонента из тега release-please ([#949](https://github.com/hexlet-volunteers/runit/issues/949)) ([f7f91b6](https://github.com/hexlet-volunteers/runit/commit/f7f91b6c2fb1fb392ce739458ff6e7f58597d938))
* **editor:** различать «сервер не отвечает» и «исполнение недоступно» ([#955](https://github.com/hexlet-volunteers/runit/issues/955)) ([bd3b257](https://github.com/hexlet-volunteers/runit/commit/bd3b257b0f27fe6a2e9c64946b82223c15a367dc))
* **security:** песочница исполнения кода и понятное сохранение сниппета ([#954](https://github.com/hexlet-volunteers/runit/issues/954)) ([3541b67](https://github.com/hexlet-volunteers/runit/commit/3541b671850f965c89563b6ecee1612e78d2f5e7))


### Miscellaneous

* **docs:** гайд для контрибьюторов — мерж, ограничения main, выпуск ([#952](https://github.com/hexlet-volunteers/runit/issues/952)) ([e780979](https://github.com/hexlet-volunteers/runit/commit/e780979c551513ea9f9d8e156b7358b67fe3e02d))
