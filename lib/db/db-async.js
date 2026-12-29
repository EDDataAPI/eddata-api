const { Worker } = require('worker_threads')
const os = require('os')
const { EDDATA_DB_WORKERS } = require('../consts')

const PATH_TO_WORKER = './lib/db/db-async-worker.js'

console.log('Initializing worker threads …')

// Sized for an 8GB RAM server: default 2 workers, capped at 4 (was up to 32!)
const CPU_CORES = os.cpus().length
const WORKER_COUNT = Math.max(1, Math.min(EDDATA_DB_WORKERS, CPU_CORES, 4))

console.log(`Hardware: CPU_CORES=${CPU_CORES}, spawning ${WORKER_COUNT} worker threads …`)

const queue = []

function asyncQuery (sql, parameters) {
  return new Promise((resolve, reject) => {
    queue.push({
      resolve,
      reject,
      message: { sql, parameters }
    })
    drainQueue()
  })
}

let workers = []
function drainQueue () {
  for (const worker of workers) {
    worker.takeWork()
  }
}

for (let i = 0; i < WORKER_COUNT; i++) {
  spawnWorker(i + 1)
}

function spawnWorker (workerNumber = null) {
  console.log(`Spawning worker ${(workerNumber !== null) ? `#${workerNumber}` : ''}`)
  const worker = new Worker(PATH_TO_WORKER)

  let job = null
  let error = null

  function takeWork () {
    if (!job && queue.length) {
      job = queue.shift()
      worker.postMessage(job.message)
    }
  }

  worker
    .on('online', () => {
      workers.push({ takeWork })
      takeWork()
    })
    .on('message', (response) => {
      const currentJob = job
      job = null
      if (currentJob) {
        if (response && response.error) {
          currentJob.reject(new Error(response.error))
        } else {
          currentJob.resolve(response?.rows ?? response)
        }
      }
      takeWork()
    })
    .on('error', (err) => {
      console.error(err)
      error = err
    })
    .on('exit', (code) => {
      workers = workers.filter(w => w.takeWork !== takeWork)
      if (job) {
        job.reject(error || new Error('Worker died'))
        job = null
      }
      if (code !== 0) {
        console.error(`Worker exited with code ${code}`)
        spawnWorker()
      }
    })
}

const dbAsync = {
  all: (sql, parameters = {}) => asyncQuery(sql, parameters),
  get: async (sql, parameters = {}) => {
    return (await asyncQuery(sql, parameters))?.[0] ?? null
  }
}

module.exports = dbAsync
