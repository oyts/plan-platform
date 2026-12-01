package com.oyts.planplatform.todo;

import jakarta.validation.Valid;
import java.time.LocalDate;
import java.util.List;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/todos")
class TodoController {
    private final TodoService service;
    TodoController(TodoService service) { this.service = service; }
    @GetMapping
    List<TodoDtos.Response> list(@AuthenticationPrincipal Jwt jwt,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
        @RequestParam(required = false) String scope,
        @RequestParam(defaultValue = "false") boolean deleted) {
        if ("INBOX".equals(scope) && from == null && to == null) return service.inbox(jwt.getSubject(), deleted);
        if (scope != null || from == null || to == null)
            throw new IllegalArgumentException("请同时选择起止日期，或单独查询全部待办。");
        return service.list(jwt.getSubject(), from, to, deleted);
    }
    @PostMapping @ResponseStatus(HttpStatus.CREATED)
    TodoDtos.Response create(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody TodoDtos.Create request) {
        return service.create(jwt.getSubject(), request);
    }
    @GetMapping("/page") Object page(@AuthenticationPrincipal Jwt jwt,@RequestParam @DateTimeFormat(iso=DateTimeFormat.ISO.DATE) LocalDate from,@RequestParam @DateTimeFormat(iso=DateTimeFormat.ISO.DATE) LocalDate to,@RequestParam(defaultValue="false") boolean deleted,@RequestParam(defaultValue="ALL") String status,@RequestParam(defaultValue="") String search,@RequestParam(defaultValue="0") int page,@RequestParam(defaultValue="20") int size){return service.page(jwt.getSubject(),from,to,deleted,status,search,page,size);}
    // Deletion is a versioned tombstone, so offline retries never silently destroy newer changes.
    @PutMapping("/{id}")
    TodoDtos.Response update(@AuthenticationPrincipal Jwt jwt, @PathVariable String id, @Valid @RequestBody TodoDtos.Update request) {
        return service.update(jwt.getSubject(), id, request);
    }
}
