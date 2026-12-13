package com.reinasleo.api.repository;

import com.reinasleo.api.model.Order;
import com.reinasleo.api.model.OrderState;
import com.reinasleo.api.model.User;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.EnumSet;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
@Transactional
@ActiveProfiles("test")
class OrderRepositoryTest {

    private static final Set<OrderState> REVENUE_STATES = EnumSet.of(
            OrderState.PAID,
            OrderState.AWAITING_SHIPMENT,
            OrderState.LABEL_CREATED,
            OrderState.HANDED_OVER,
            OrderState.IN_TRANSIT,
            OrderState.READY_FOR_PICKUP,
            OrderState.DELIVERED
    );

    @Autowired private OrderRepository orderRepository;
    @Autowired private UserRepository userRepository;
    @Autowired private EntityManager em;

    private User buyer;

    @BeforeEach
    void setUp() {
        buyer = userRepository.save(new User(
                "order-rev-" + UUID.randomUUID() + "@example.com",
                "Alice", "Smith", "hash",
                LocalDate.of(1990, 1, 1), false, true));
    }

    private Order saveOrder(String dbStatus, String total, Instant createdAt) {
        Order order = new Order(buyer, new BigDecimal(total));
        order.setStatus(dbStatus);
        Order saved = orderRepository.saveAndFlush(order);
        if (createdAt != null) {
            em.createNativeQuery("UPDATE orders SET created_at = ?1 WHERE id = ?2")
                    .setParameter(1, Timestamp.from(createdAt))
                    .setParameter(2, saved.getId())
                    .executeUpdate();
        }
        return saved;
    }

    @Test
    void sumTotalRevenue_countsOnlyPaidAndFulfilledStatesAcrossAllOrderStateValues() {
        BigDecimal expected = BigDecimal.ZERO;
        for (OrderState state : OrderState.values()) {
            saveOrder(state.toDbValue(), "100.00", null);
            if (REVENUE_STATES.contains(state)) {
                expected = expected.add(new BigDecimal("100.00"));
            }
        }
        // Legacy DB aliases from V24: 'shipped' counts (alias of handed_over), 'pending' does not
        saveOrder("shipped", "50.00", null);
        saveOrder("pending", "75.00", null);
        expected = expected.add(new BigDecimal("50.00"));

        em.flush();
        em.clear();

        assertThat(orderRepository.sumTotalRevenue()).isEqualByComparingTo(expected);
        assertThat(expected).isEqualByComparingTo("750.00");
    }

    @Test
    void sumRevenueAfter_respectsBothStatusAllowListAndTimestamp() {
        Instant now = Instant.now();
        Instant cutoff = now.minus(7, ChronoUnit.DAYS);

        // Old paid/delivered orders before cutoff -> excluded from sumRevenueAfter
        saveOrder("paid", "1000.00", cutoff.minus(1, ChronoUnit.DAYS));
        saveOrder("delivered", "2000.00", cutoff.minus(2, ChronoUnit.HOURS));

        // Recent unpaid/cancelled/refunded orders after cutoff -> excluded by allow-list
        saveOrder("draft", "500.00", now.minus(1, ChronoUnit.HOURS));
        saveOrder("pending", "500.00", now.minus(1, ChronoUnit.HOURS));
        saveOrder("awaiting_payment", "500.00", now.minus(1, ChronoUnit.HOURS));
        saveOrder("cancelled", "500.00", now.minus(1, ChronoUnit.HOURS));
        saveOrder("payment_failed", "500.00", now.minus(1, ChronoUnit.HOURS));
        saveOrder("refunded", "500.00", now.minus(1, ChronoUnit.HOURS));
        saveOrder("returned", "500.00", now.minus(1, ChronoUnit.HOURS));
        saveOrder("expired_pickup", "500.00", now.minus(1, ChronoUnit.HOURS));

        // Recent paid/fulfilled orders after cutoff -> included
        saveOrder("paid", "110.00", now.minus(1, ChronoUnit.HOURS));
        saveOrder("awaiting_shipment", "120.00", now.minus(1, ChronoUnit.HOURS));
        saveOrder("label_created", "130.00", now.minus(1, ChronoUnit.HOURS));
        saveOrder("handed_over", "140.00", now.minus(1, ChronoUnit.HOURS));
        saveOrder("shipped", "150.00", now.minus(1, ChronoUnit.HOURS));
        saveOrder("in_transit", "160.00", now.minus(1, ChronoUnit.HOURS));
        saveOrder("ready_for_pickup", "170.00", now.minus(1, ChronoUnit.HOURS));
        saveOrder("delivered", "180.00", now.minus(1, ChronoUnit.HOURS));

        em.flush();
        em.clear();

        assertThat(orderRepository.sumRevenueAfter(cutoff)).isEqualByComparingTo("1160.00");
        assertThat(orderRepository.sumTotalRevenue()).isEqualByComparingTo("4160.00");
    }

    @Test
    void revenueQueriesReturnZeroWhenNoQualifyingOrdersExist() {
        saveOrder("awaiting_payment", "300.00", null);
        saveOrder("cancelled", "400.00", null);
        saveOrder("refunded", "500.00", null);
        em.flush();
        em.clear();

        assertThat(orderRepository.sumTotalRevenue()).isEqualByComparingTo("0");
        assertThat(orderRepository.sumRevenueAfter(Instant.now().minus(1, ChronoUnit.DAYS)))
                .isEqualByComparingTo("0");
    }
}
