# Third-Party Notices

Mini Project Manager bundles the following open-source packages into its single-file
HTML build. The build copies the full license texts into `dist/licenses/`.

## Runtime dependencies

| Package | Version | License | Copyright |
| --- | --- | --- | --- |
| dhtmlx-gantt (Community Edition) | 10.1.1 | MIT | Copyright (c) 2026 XB Software |
| sortablejs | 1.15.7 | MIT | Copyright (c) 2019 Max Leiter and contributors |
| xlsx-js-style (SheetJS Community Edition + styles) | 1.2.0 | Apache-2.0 | Copyright (c) SheetJS LLC; style additions by Brent Ely |
| zod | 4.6.7 | MIT | Copyright (c) 2020 Colin Hock |

## Build-time dependencies

| Package | License |
| --- | --- |
| vite | MIT |
| vite-plugin-singlefile | MIT |
| typescript | Apache-2.0 |

MIT-licensed components are used under the MIT License. The full MIT text is
included in each package license file copied by the build. SheetJS and
xlsx-js-style are used under the Apache License 2.0; the full license is copied
to `dist/licenses/xlsx-js-style-LICENSE.md`.

The application itself contains no remote font, script, image, or stylesheet
requests at runtime. DHTMLX's optional remote Inter font declarations are
stripped from the production build; the UI uses system fonts.
