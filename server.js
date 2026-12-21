// Windows Task Scheduler starts Node directly with the selected data directory.
if (process.argv[2] === '--home' && process.argv[3]) process.env.MINIDESK_HOME = process.argv[3]
require('./src/main.cts')
  .main()
  .catch((e) => {
    console.error('MiniDesk:', e.message)
    process.exitCode = 1
  })
