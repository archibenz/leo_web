package com.reinasleo.api.service;

import com.reinasleo.api.model.Order;
import com.reinasleo.api.model.OrderItem;
import com.reinasleo.api.repository.OrderRepository;
import com.reinasleo.api.repository.ProductRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.Map;
import java.util.TreeMap;

/**
 * Releases reserved product stock back to inventory once per order.
 * Caller must hold an active transaction and a pessimistic lock on the order.
 */
@Service
public class OrderStockService {

    private static final Logger log = LoggerFactory.getLogger(OrderStockService.class);

    private final ProductRepository productRepository;
    private final OrderRepository orderRepository;

    public OrderStockService(ProductRepository productRepository, OrderRepository orderRepository) {
        this.productRepository = productRepository;
        this.orderRepository = orderRepository;
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public boolean releaseStockIfHeld(Order lockedOrder) {
        if (lockedOrder.isStockReleased()) {
            return false;
        }

        Map<String, Integer> qtyByProduct = new TreeMap<>();
        for (OrderItem item : lockedOrder.getItems()) {
            qtyByProduct.merge(item.getProduct().getId(), item.getQuantity(), Integer::sum);
        }

        for (Map.Entry<String, Integer> entry : qtyByProduct.entrySet()) {
            String productId = entry.getKey();
            int qty = entry.getValue();
            productRepository.findByIdForUpdate(productId).ifPresentOrElse(product -> {
                product.setStockQuantity(product.getStockQuantity() + qty);
                productRepository.save(product);
            }, () -> log.error("Cannot release stock for order {}: product {} not found",
                    lockedOrder.getId(), productId));
        }

        lockedOrder.setStockReleased(true);
        orderRepository.save(lockedOrder);
        return true;
    }
}
