const path = require('path')
const gulp = require('gulp')
const browser = require('browser-sync')
const rimraf = require('rimraf')
const hb = require('gulp-hb')
const through = require('through2')
const imagemin = require('gulp-imagemin')
const inlineCSS = require('gulp-inline-css')
const rename = require('gulp-rename')
const glob = require('glob')
const multiDest = require('gulp-multi-dest')
const zip = require('gulp-zip')
const fs = require('fs')
const jsonTransform = require('gulp-json-transform')

const DIST_RE = new RegExp('^dist/([^/]+)/(promotional|transactional)/([^/]+)/')

exports.default = gulp.series(clean, build, images, compress, copymeta)

exports.dev = gulp.series(exports.default, server, watch)

const metaJson = require('./src/meta')

const meta = process.env.NODE_ENV === 'production'
  ? {
    static: '{{ static }}',
    hostId: '{{ hostId }}',
    hostContent: '{{ hostContent }}',
    email: '{{ email }}',
    token: '{{ token }}',
    year: '{{ year }}'
  }
  : {
    year: (new Date()).getFullYear(),
    ...metaJson.env.develop
  }

function clean(done) {
  rimraf('dist', done)
}

function build() {
  return gulp.src('src/locales/*/messages.json')
    .pipe(through.obj((file, enc, cb) => {
      const lang = file.relative.split('/')[0]
      const data = {
        lang,
        dir: lang === 'ar' ? 'rtl' : 'ltr',
        align: lang === 'ar' ? 'right' : 'left',
        translation: JSON.parse(file.contents.toString()),
        copyright: `© ${meta.year} Jibrel Limited`,
        ...meta,
      }

      gulp.src('src/templates/**/*.hbs')
        .pipe(hb({
          partials: 'src/{layouts,partials}/*.hbs',
          helpers: 'src/helpers/*.js',
          data,
        }))
        .pipe(inlineCSS({
          applyStyleTags: false,
          removeStyleTags: false,
          url: `file://${path.resolve(__dirname, 'src')}`,
        }))
        .pipe(rename((path) => {
          path.dirname = `${path.dirname}/${path.basename}`
          path.basename = 'index'
          path.extname = '.html'
        }))
        .pipe(gulp.dest(`dist/${lang}`))
        .on('error', cb)
        .on('end', cb)
    }))
}

function images() {
  const subdirs = glob
    .sync('dist/**/index.html')
    .map(filepath => {
      const [, lang, type, templateName] = filepath.match(DIST_RE)

      if (type === 'transactional') {
        return null
      }

      return `dist/${lang}/${type}/${templateName}/images`
    })
    .filter(Boolean)

  return gulp.src('src/images/*')
    .pipe(imagemin())
    .pipe(multiDest(subdirs))
}

function compress(cb) {
  const subtasks = glob
    .sync('dist/**/index.html')
    .map(filepath => {
      const [, lang, type, templateName] = filepath.match(DIST_RE)

      const compressSingleEmailTemplate = function () {
        return gulp.src(`dist/${lang}/${type}/${templateName}/**/*`)
          .pipe(zip(`${templateName}.zip`))
          .pipe(gulp.dest(`dist/${lang}/${type}`))
      }

      compressSingleEmailTemplate.displayName = `compress ${lang}/${type}/${templateName}`

      return compressSingleEmailTemplate
    })

  return gulp.parallel.apply(
    gulp,
    subtasks,
  )(cb)
}

function copymeta() {
  const translations = glob
    .sync('src/locales/*/messages.json')
    .map(filepath => {
      const lang = filepath.split('/')[2]
      const translation = JSON.parse(
        fs.readFileSync(
          path.resolve(process.cwd(), filepath),
          'utf8'
        )
      )

      return [lang, translation]
    })
    .reduce((memo, value) => {
      memo[value[0]] = value[1]
      return memo
    }, {})
  const locales = Object.keys(translations)

  return gulp.src('src/meta.json')
    .pipe(jsonTransform((data) => {
      const types = Object.keys(data.subject)

      const subject = locales.reduce((localeMemo, locale) => {
        localeMemo[locale] = types.reduce((typeMemo, type) => {
          const idxs = Object.keys(data.subject[type])

          typeMemo[type] = idxs.reduce((translationMemo, idx) => {
            const key = data.subject[type][idx]
            translationMemo[idx] = translations[locale][key] || translations.en[key]
            return translationMemo
          }, {})

          return typeMemo
        }, {})

        return localeMemo
      }, {})

      return {
        ...data,
        subject,
      }
    }, 2))
    .pipe(gulp.dest('dist'))
}

function server(done) {
  browser.init({
    server: './dist',
    startPath: 'en/promotional/founder'
  })
  done()
}

function watch() {
  gulp.watch('src/**/*.{hbs,js,css}').on('all', gulp.series(build, browser.reload))
  gulp.watch('src/images/*').on('all', gulp.series(images, browser.reload))
}
