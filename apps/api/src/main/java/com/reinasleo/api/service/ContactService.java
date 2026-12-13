package com.reinasleo.api.service;

import com.reinasleo.api.dto.ContactRequest;
import com.reinasleo.api.model.ContactMessage;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;
import java.util.UUID;

@Service
public class ContactService {

    static final int MAX_MESSAGES = 200;

    private final Deque<ContactMessage> messages = new ArrayDeque<>(MAX_MESSAGES);

    public ContactMessage save(ContactRequest request) {
        ContactMessage message = new ContactMessage(
                UUID.randomUUID(),
                request.name(),
                request.email(),
                request.message(),
                Instant.now()
        );
        synchronized (messages) {
            if (messages.size() >= MAX_MESSAGES) {
                messages.removeFirst();
            }
            messages.addLast(message);
        }
        return message;
    }

    public List<ContactMessage> list() {
        synchronized (messages) {
            return List.copyOf(messages);
        }
    }
}
