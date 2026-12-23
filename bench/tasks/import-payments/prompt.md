The nightly payment import dies whenever the bank file has a malformed row, and nothing after it gets booked. Fix `importPayments` in `import.js` so one bad row no longer stops the run.
