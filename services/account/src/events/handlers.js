const { isUuid } = require('../validate');

const CONTRACT_COMPLETED = 'contract.completed';
const CONTRACT_COMPLETED_QUEUE = 'account.contract.completed';

/**
 * contract.completed { contractId, driverId, vehicleId }
 * At the end of a work-and-pay contract the driver becomes the vehicle's owner.
 * If the payload carries `type: "rental"`, ownership does not change.
 */
function contractCompletedHandler({ vehicles, logger, metrics }) {
  return async (payload) => {
    const { contractId, driverId, vehicleId, type } = payload || {};
    if (!contractId || !isUuid(driverId) || !isUuid(vehicleId)) {
      metrics.eventsConsumed.inc({ event: CONTRACT_COMPLETED, result: 'invalid' });
      logger.warn('Ignoring invalid contract.completed payload', { payload });
      return;
    }
    if (type === 'rental') {
      metrics.eventsConsumed.inc({ event: CONTRACT_COMPLETED, result: 'rental' });
      logger.info('Rental contract completed, ownership unchanged', { contractId, vehicleId });
      return;
    }

    const result = await vehicles.transferOwnership({
      vehicleId,
      newOwnerId: driverId,
      contractId: String(contractId),
    });
    metrics.eventsConsumed.inc({ event: CONTRACT_COMPLETED, result: result.status });
    logger.info('Handled contract.completed', { contractId, vehicleId, driverId, ...result });
  };
}

module.exports = { contractCompletedHandler, CONTRACT_COMPLETED, CONTRACT_COMPLETED_QUEUE };
