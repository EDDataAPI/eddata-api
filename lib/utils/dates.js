// Get ISO timestamp in future or past, by number of days
// e.g. -30 for 30 days ago, or 1 for tomorrow
function getISOTimestamp (numberOfDays) {
  const parsed = Number.parseInt(numberOfDays, 10)
  const i = Number.isFinite(parsed) ? parsed : 0
  const now = new Date()

  if (i > 0) {
    const futureDate = new Date(now)
    futureDate.setDate(now.getDate() + i)
    return futureDate.toISOString()
  } else {
    const pastDate = new Date(now)
    pastDate.setDate(now.getDate() - Math.abs(i))
    return pastDate.toISOString()
  }
}

function getISODate (numberOfDays) {
  return getISOTimestamp(numberOfDays).split('T')[0]
}

module.exports = {
  getISOTimestamp,
  getISODate
}
